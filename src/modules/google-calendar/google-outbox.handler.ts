import { Injectable, OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { EventsService } from '../../infra/events/events.service.js';
import { OutboxService, type OutboxOutcome } from '../outbox/outbox.service.js';
import { GoogleCalendarApi } from './google-calendar.api.js';
import { GoogleCredentialsService } from './google-credentials.service.js';
import { GoogleSyncService } from './google-sync.service.js';

const syncPayloadSchema = z.object({ appointmentId: z.string().min(1) });

const payloadSchema = z.object({
  appointmentId: z.string(),
  staffId: z.string().min(1),
  googleEventId: z.string().min(1),
});

/**
 * The two things the outbox does for Google. A change to an appointment brings its event in line
 * (the writer queued the row with the change; this subscriber drains it once the change committed,
 * and the minute tick retries what did not finish). Deleting an appointment removes its event,
 * idempotent: Google's 404 and 410 count as done.
 */
@Injectable()
export class GoogleOutboxHandler implements OnModuleInit {
  constructor(
    private readonly outbox: OutboxService,
    private readonly credentials: GoogleCredentialsService,
    private readonly api: GoogleCalendarApi,
    private readonly sync: GoogleSyncService,
    private readonly events: EventsService,
  ) {}

  onModuleInit(): void {
    this.outbox.register('gcal_delete_event', (payload) =>
      this.deleteEvent(payload),
    );
    this.outbox.register('gcal_sync_appointment', (payload) =>
      this.syncAppointment(payload),
    );
    this.events.onAppointmentChanged(async () => {
      await this.outbox.drain();
    });
  }

  async syncAppointment(raw: unknown): Promise<OutboxOutcome> {
    const parsed = syncPayloadSchema.safeParse(raw);
    if (!parsed.success)
      return {
        status: 'failed',
        error: `invalid payload: ${parsed.error.message}`,
      };
    await this.sync.sync(parsed.data.appointmentId);
    return { status: 'done' };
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
