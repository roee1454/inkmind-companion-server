import type { TimeInterval } from '../../platform/common/time/time-intervals.js';

/**
 * What the bot needs from the artist's personal Google Calendar when it checks a slot: busy intervals of a
 * day, and the events of a range. An abstract class, so the Google Calendar module provides the real thing
 * (`GoogleBusyService`) without the bot depending on it.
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
