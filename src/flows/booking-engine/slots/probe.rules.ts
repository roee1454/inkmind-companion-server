import { toYmd } from '../../../platform/common/time/date-utils.js';
import type { SlotCheck } from './slot.rules.js';

// The calendar question asked before the slot stage (BC-085, Roee 2026-12-20): "are you free Tuesday?" is answered
// from the calendar at once, free or taken, and nothing is booked until the artist has estimated.

/** A stretch of a day in which a session of the request's length can start anywhere. */
export interface FreeWindow {
  from: Date;
  to: Date;
}

/** What the slot reading said about the days around the one asked for. */
export type ProbeNote =
  | { kind: 'day_full'; day: string | null; why?: string; lastDay?: string; note?: string | null }
  | { kind: 'part_full'; day: string };

export type Probe =
  /** The time asked for is free (kept quietly for the customer). */
  | { kind: 'free'; start: Date; staffId: string; artist: string | null }
  /** Taken or not bookable, with the nearest free times. */
  | { kind: 'taken'; start: Date; check: SlotCheck; artist: string | null }
  /** A day with room, said without an hour: the hour is asked (Roee, decision 4). */
  | { kind: 'day_open'; date: string; partFull: boolean }
  /** "Which hours is he free": the free stretches of the days asked about. */
  | { kind: 'hours'; days: { date: string; windows: FreeWindow[] }[] }
  /** A stretch of days, the earliest free time, or a full day: the days with room. */
  | { kind: 'days'; offered: Date[]; note: ProbeNote | null }
  | { kind: 'which_day' }
  | { kind: 'unclear'; said?: string }
  /** Google Calendar and the studio's records disagree: the only calendar question staff answer (Roee, decision 5). */
  | { kind: 'mismatch'; start: Date | null; date: string; artist: string | null; why: 'unreadable' | 'orphan_event' };

/** How long a time found free is kept for the customer before the artist estimates, at most (BC-085). */
export const QUIET_HOLD_DAYS = 7;

/** The quiet hold ends at the earlier of the slot itself and `QUIET_HOLD_DAYS` from now. */
export function quietHoldUntil(start: Date, now: Date): Date {
  const cap = new Date(now.getTime() + QUIET_HOLD_DAYS * 86_400_000);
  return start < cap ? start : cap;
}

/** Whether the answer asks the customer something back (an hour, a day), so the turn asks nothing else. */
export function asksBack(p: Probe): boolean {
  return p.kind === 'day_open' || p.kind === 'hours' || p.kind === 'days' || p.kind === 'which_day' || p.kind === 'unclear';
}

/**
 * Free starts as stretches of the day: starts closer together than a session merge, and each stretch ends when its
 * last session would ("10:00, 10:30 ... 14:00" with two-hour sessions is 10:00 to 16:00).
 */
export function freeWindows(starts: readonly Date[], minutes: number): FreeWindow[] {
  const sorted = [...starts].sort((a, b) => a.getTime() - b.getTime());
  const out: FreeWindow[] = [];
  for (const s of sorted) {
    const end = new Date(s.getTime() + minutes * 60_000);
    const last = out.at(-1);
    if (last && s.getTime() <= last.to.getTime()) last.to = end > last.to ? end : last.to;
    else out.push({ from: s, to: end });
  }
  return out;
}

/** An hour said after a day: the day said before with this hour, as a `slotText`. */
export function onDay(start: Date): string {
  const hh = String(start.getHours()).padStart(2, '0');
  const mm = String(start.getMinutes()).padStart(2, '0');
  return `${toYmd(start)} ${hh}:${mm}`;
}
