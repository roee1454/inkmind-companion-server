import type { TimeInterval } from '../../common/time/time-intervals.js';

/**
 * What the bot needs from the artist's personal Google Calendar when it checks a slot: busy intervals of a
 * day, and the events of a range. An abstract class, so P5 plugs the real Google integration in; until
 * then `NoGoogleBusy` answers "nothing is busy" (no artist has connected a calendar to the new server).
 */
export abstract class GoogleBusyPort {
  abstract busyIntervals(
    staffId: string,
    dateYmd: string,
    knownEventIds: Set<string>,
  ): Promise<TimeInterval[]>;
  abstract events(
    staffId: string,
    fromIso: string,
    toIso: string,
  ): Promise<unknown[]>;
  abstract filterForDay(
    events: unknown[],
    dateYmd: string,
    knownEventIds: Set<string>,
  ): TimeInterval[];
}

/** INTERIM (replaced by the Google Calendar integration in P5): no personal events block any slot. */
export class NoGoogleBusy extends GoogleBusyPort {
  async busyIntervals(): Promise<TimeInterval[]> {
    return [];
  }
  async events(): Promise<unknown[]> {
    return [];
  }
  filterForDay(): TimeInterval[] {
    return [];
  }
}
