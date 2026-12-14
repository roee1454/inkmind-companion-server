import { resolveHebrewDateExpression } from '../../../domain/booking-requests/datetime/date-resolution-engine.rules.js';

// The code's side of choosing a slot (docs/bot-spec/01-booking-request.md, state 5). Local dates are
// studio dates: the process runs in the studio timezone.

export type SlotWords =
  | { kind: 'exact'; start: Date }
  | { kind: 'day'; date: string }
  | { kind: 'choices'; dates: string[] }
  | { kind: 'unknown' };

/** The customer's slot words as a start, a day without an hour, a few candidate days, or nothing. */
export function readSlotWords(text: string, now: Date): SlotWords {
  const r = resolveHebrewDateExpression(text, now);
  if (r.status === 'resolved') {
    if (!r.timeSlot) return { kind: 'day', date: r.date };
    const [y, m, d] = r.date.split('-').map(Number);
    const [hh, mm] = r.timeSlot.split(':').map(Number);
    return { kind: 'exact', start: new Date(y, m - 1, d, hh, mm) };
  }
  if (r.status === 'ambiguous' && r.candidates?.length) return { kind: 'choices', dates: r.candidates.map((c) => c.date) };
  return { kind: 'unknown' };
}

export type SlotRuleProblem = 'past' | 'same_day' | 'beyond_horizon';

export type SlotProblem = SlotRuleProblem | 'closed' | 'outside_hours' | 'taken' | 'artist_unknown';

export interface SlotCheck {
  /** The verdict the booking request machine reads (`slotCheck`). */
  check: 'ok' | 'taken' | 'invalid';
  problem: SlotProblem | null;
  /** Up to three free slots closest to the one asked for (R23). */
  alternatives: Date[];
}

/** Booking is from tomorrow on, up to the horizon. */
export function slotRuleProblem(start: Date, now: Date, horizonDays: number): SlotRuleProblem | null {
  if (start <= now) return 'past';
  const tomorrow = new Date(now);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (start < tomorrow) return 'same_day';
  const horizon = new Date(tomorrow);
  horizon.setDate(horizon.getDate() + horizonDays);
  if (start >= horizon) return 'beyond_horizon';
  return null;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** The `n` free slots closest to the one asked for: the same day first, then the nearest days, each by closeness in time. */
export function nearestAlternatives(requested: Date, free: Date[], n = 3): Date[] {
  const dayMs = 86_400_000;
  const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const score = (d: Date) => {
    const sameDay = dayKey(d) === dayKey(requested);
    const dayGap = Math.round(Math.abs(new Date(d).setHours(0, 0, 0, 0) - new Date(requested).setHours(0, 0, 0, 0)) / dayMs);
    return (sameDay ? 0 : 1) * 1e6 + dayGap * 1e4 + Math.abs(minutes(d) - minutes(requested));
  };
  return [...free].sort((a, b) => score(a) - score(b) || a.getTime() - b.getTime()).slice(0, n);
}

/** Whether two stretches of time, each a start and minutes, share any minute. */
export const overlaps = (a: Date, aMin: number, b: Date, bMin: number): boolean =>
  a.getTime() < b.getTime() + bMin * 60_000 && b.getTime() < a.getTime() + aMin * 60_000;
