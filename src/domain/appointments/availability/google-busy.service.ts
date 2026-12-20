import { Injectable, Logger } from '@nestjs/common';
import type { TimeInterval } from '../../../platform/common/time/time-intervals.js';
import {
  GoogleCalendarApi,
  type GoogleEvent,
} from '../../../integrations/google-calendar/google-calendar.api.js';
import { busyIntervalsForDay } from './google-busy.rules.js';
import { GoogleCredentialsService, NotConnectedError } from '../../staff/google-calendar/google-credentials.service.js';

/**
 * The artist's personal Google events as busy time. Any failure reads as "nothing busy": availability must never break.
 * A failure is logged (B5), and `read` tells it apart from an artist with no calendar connected.
 */
@Injectable()
export class GoogleBusyService {
  private readonly logger = new Logger(GoogleBusyService.name);

  constructor(
    private readonly credentials: GoogleCredentialsService,
    private readonly api: GoogleCalendarApi,
  ) {}

  async events(
    staffId: string,
    fromIso: string,
    toIso: string,
  ): Promise<GoogleEvent[]> {
    return (await this.read(staffId, fromIso, toIso)).events ?? [];
  }

  /** The events, or `events: null` when a connected calendar could not be read. */
  async read(staffId: string, fromIso: string, toIso: string): Promise<{ connected: boolean; events: GoogleEvent[] | null }> {
    try {
      const { accessToken, calendarId } = await this.credentials.accessToken(staffId);
      return { connected: true, events: await this.api.listEvents(accessToken, calendarId, fromIso, toIso) };
    } catch (error) {
      if (error instanceof NotConnectedError) return { connected: false, events: [] };
      this.logger.warn(`staff=${staffId} Google Calendar not read: ${String(error)}`);
      return { connected: true, events: null };
    }
  }

  async busyIntervals(
    staffId: string,
    dateYmd: string,
    knownEventIds: Set<string>,
  ): Promise<TimeInterval[]> {
    const [y = 2026, m = 1, d = 1] = dateYmd.split('-').map(Number);
    const events = await this.events(
      staffId,
      new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
      new Date(y, m - 1, d, 23, 59, 59, 999).toISOString(),
    );
    return busyIntervalsForDay(events, dateYmd, knownEventIds);
  }

  filterForDay(
    events: unknown[],
    dateYmd: string,
    knownEventIds: Set<string>,
  ): TimeInterval[] {
    return busyIntervalsForDay(events as GoogleEvent[], dateYmd, knownEventIds);
  }
}
