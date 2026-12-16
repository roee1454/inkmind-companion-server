import { describe, expect, it } from 'vitest';
import { busyIntervalsForDay } from './google-busy.rules.js';

describe('Google Busy Intervals Filtering (busyIntervalsForDay)', () => {
  it('converts standard timed events into minutes from midnight', () => {
    const events = [
      {
        id: 'ev-1',
        summary: 'Doctor Appointment',
        start: { dateTime: '2026-04-15T14:00:00+03:00' },
        end: { dateTime: '2026-04-15T15:30:00+03:00' },
      },
    ];

    const intervals = busyIntervalsForDay(events, '2026-04-15');
    expect(intervals).toHaveLength(1);
    expect(intervals[0]).toEqual({ start: 14 * 60, end: 15 * 60 + 30 });
  });

  it('ignores transparent (free) events', () => {
    const events = [
      {
        id: 'ev-free',
        summary: 'Reminder',
        transparency: 'transparent',
        start: { dateTime: '2026-04-15T10:00:00+03:00' },
        end: { dateTime: '2026-04-15T11:00:00+03:00' },
      },
    ];

    const intervals = busyIntervalsForDay(events, '2026-04-15');
    expect(intervals).toHaveLength(0);
  });

  it("ignores the studio's own marked events even when their appointment is gone", () => {
    const events = [
      {
        id: 'orphan',
        summary: 'נועה — תור קעקוע',
        extendedProperties: { private: { inkmindStudioEvent: '1' } },
        start: { dateTime: '2026-04-15T13:00:00+03:00' },
        end: { dateTime: '2026-04-15T15:00:00+03:00' },
      },
    ];
    expect(busyIntervalsForDay(events, '2026-04-15')).toHaveLength(0);
  });

  it('ignores cancelled events', () => {
    const events = [
      {
        id: 'ev-cancelled',
        summary: 'Cancelled meeting',
        status: 'cancelled',
        start: { dateTime: '2026-04-15T12:00:00+03:00' },
        end: { dateTime: '2026-04-15T13:00:00+03:00' },
      },
    ];

    const intervals = busyIntervalsForDay(events, '2026-04-15');
    expect(intervals).toHaveLength(0);
  });

  it('ignores Inkmind synced events matching excludeEventIds to prevent duplicate busy slots', () => {
    const events = [
      {
        id: 'inkmind-google-id',
        summary: 'Tattoo Session',
        start: { dateTime: '2026-04-15T16:00:00+03:00' },
        end: { dateTime: '2026-04-15T18:00:00+03:00' },
      },
    ];

    const exclude = new Set(['inkmind-google-id']);
    const intervals = busyIntervalsForDay(events, '2026-04-15', exclude);
    expect(intervals).toHaveLength(0);
  });

  it('marks entire day (0 to 1440) for all-day events', () => {
    const events = [
      {
        id: 'all-day-1',
        summary: 'Studio Vacation',
        start: { date: '2026-04-15' },
        end: { date: '2026-04-16' },
      },
    ];

    const intervals = busyIntervalsForDay(events, '2026-04-15');
    expect(intervals).toHaveLength(1);
    expect(intervals[0]).toEqual({ start: 0, end: 1440 });
  });

  it('ignores events occurring on a different date', () => {
    const events = [
      {
        id: 'ev-tomorrow',
        summary: 'Tomorrow meeting',
        start: { dateTime: '2026-04-16T14:00:00+03:00' },
        end: { dateTime: '2026-04-16T15:00:00+03:00' },
      },
    ];

    const intervals = busyIntervalsForDay(events, '2026-04-15');
    expect(intervals).toHaveLength(0);
  });
});
