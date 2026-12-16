import type { TimeInterval } from '../../../platform/common/time/time-intervals.js';
import { STUDIO_EVENT_MARK, type GoogleEvent } from '../../../integrations/google-calendar/google-calendar.api.js';

/**
 * Google events of one date (YYYY-MM-DD) as busy intervals, in minutes from midnight. Free
 * ("transparent") and cancelled events do not block, nor do the studio's own synced events
 * (`excludeEventIds`, or marked as the studio's), or every appointment would block itself.
 */
export function busyIntervalsForDay(
  events: GoogleEvent[],
  dateStr: string,
  excludeEventIds: Set<string> = new Set(),
): TimeInterval[] {
  const [year = 2026, month = 1, day = 1] = dateStr.split('-').map(Number);
  const dayStart = new Date(year, month - 1, day, 0, 0, 0, 0);
  const dayEnd = new Date(year, month - 1, day, 23, 59, 59, 999);
  const intervals: TimeInterval[] = [];

  for (const ev of events) {
    if (ev.status === 'cancelled' || ev.transparency === 'transparent')
      continue;
    if (ev.id && excludeEventIds.has(ev.id)) continue;
    // The studio's own copy of an appointment is busy through the appointment itself: one whose
    // appointment is gone (deleted, or the database reset) must not keep the slot taken.
    if (ev.extendedProperties?.private?.[STUDIO_EVENT_MARK]) continue;

    if (ev.start?.date) {
      // All-day; Google's end date is exclusive.
      const endDate = ev.end?.date || ev.start.date;
      if (dateStr >= ev.start.date && dateStr < endDate)
        intervals.push({ start: 0, end: 1440 });
      continue;
    }
    if (ev.start?.dateTime && ev.end?.dateTime) {
      const evStart = new Date(ev.start.dateTime);
      const evEnd = new Date(ev.end.dateTime);
      if (
        evEnd.getTime() <= dayStart.getTime() ||
        evStart.getTime() >= dayEnd.getTime()
      )
        continue;
      const start = Math.max(
        0,
        Math.floor((evStart.getTime() - dayStart.getTime()) / 60_000),
      );
      const end = Math.min(
        1440,
        Math.ceil((evEnd.getTime() - dayStart.getTime()) / 60_000),
      );
      if (end > start) intervals.push({ start, end });
    }
  }
  return intervals;
}
