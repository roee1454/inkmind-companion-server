import { Injectable, OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import {
  OutboxService,
  type OutboxOutcome,
} from '../../platform/outbox/outbox.service.js';
import { GoogleCalendarApi } from '../../integrations/google-calendar/google-calendar.api.js';
import { GoogleCredentialsService } from '../../domain/staff/google-calendar/google-credentials.service.js';

const payloadSchema = z.object({
  appointmentId: z.string(),
  staffId: z.string().min(1),
  googleEventId: z.string().min(1),
});

/** Deleting an appointment removes its Google event, after the delete committed. Idempotent: Google's 404 and 410 count as done. */
@Injectable()
export class GoogleOutboxWorker implements OnModuleInit {
  constructor(
    private readonly outbox: OutboxService,
    private readonly credentials: GoogleCredentialsService,
    private readonly api: GoogleCalendarApi,
  ) {}

  onModuleInit(): void {
    this.outbox.register('gcal_delete_event', (payload) =>
      this.deleteEvent(payload),
    );
  }

  async deleteEvent(raw: unknown): Promise<OutboxOutcome> {
    const parsed = payloadSchema.safeParse(raw);
    if (!parsed.success)
      return {
        status: 'failed',
        error: `invalid payload: ${parsed.error.message}`,
      };
    const { staffId, googleEventId } = parsed.data;
    // The artist disconnected or was deleted since: their calendar is out of reach and there is nothing left to clean up.
    if (!(await this.credentials.isConnected(staffId)))
      return { status: 'done' };
    try {
      const { accessToken, calendarId } =
        await this.credentials.accessToken(staffId);
      await this.api.deleteEvent(accessToken, calendarId, googleEventId);
      return { status: 'done' };
    } catch (error) {
      return {
        status: 'retry',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
