import { Injectable } from '@nestjs/common';
import type { TimeInterval } from '../../platform/common/time/time-intervals.js';
import { GoogleBusyPort } from '../bot/google-busy.port.js';
import {
  GoogleCalendarApi,
  type GoogleEvent,
} from '../../integrations/google-calendar/google-calendar.api.js';
import { busyIntervalsForDay } from './google-busy.rules.js';
import { GoogleCredentialsService } from '../../domain/staff/google-credentials.service.js';

/** The artist's personal Google events as busy time. Any failure reads as "nothing busy": availability must never break (bug 24). */
@Injectable()
export class GoogleBusyService extends GoogleBusyPort {
  constructor(
    private readonly credentials: GoogleCredentialsService,
    private readonly api: GoogleCalendarApi,
  ) {
    super();
  }

  async events(
    staffId: string,
    fromIso: string,
    toIso: string,
  ): Promise<GoogleEvent[]> {
    try {
      const { accessToken, calendarId } =
        await this.credentials.accessToken(staffId);
      return await this.api.listEvents(accessToken, calendarId, fromIso, toIso);
    } catch {
      return [];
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
