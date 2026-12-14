import { resolveHebrewDateExpression } from '../../../domain/booking-requests/datetime/date-resolution-engine.rules.js';
import type { TimeOfDay } from '../../../domain/booking-requests/datetime/time-extraction.rules.js';

// The code's side of choosing a slot (docs/bot-spec/01-booking-request.md, state 5). Local dates are
// studio dates: the process runs in the studio timezone.

export type SlotWords =
  | { kind: 'exact'; start: Date }
  | { kind: 'day'; date: string; timeOfDay?: TimeOfDay }
  | { kind: 'choices'; dates: string[] }
  | { kind: 'unknown' };

/** The customer's slot words as a start, a day without an hour, a few candidate days, or nothing. */
export function readSlotWords(text: string, now: Date): SlotWords {
  const r = resolveHebrewDateExpression(text, now);
  if (r.status === 'resolved') {
    if (!r.timeSlot) return { kind: 'day', date: r.date, ...(r.timeOfDay ? { timeOfDay: r.timeOfDay } : {}) };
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

/** The hours each part of the day covers ("בצהריים" is 12 to 15), as [from, to) local hours. */
const PART_OF_DAY: Record<TimeOfDay, [number, number]> = {
  morning: [6, 12],
  noon: [12, 15],
  afternoon: [15, 18],
  evening: [18, 22],
  night: [22, 24],
};

/**
 * Free slots for a day with a part named ("בצהריים"): the ones in that part, and when fewer than three, the
 * closest others to make three; no part named keeps them all.
 */
export function preferPartOfDay(slots: readonly Date[], part: TimeOfDay | undefined): Date[] {
  if (!part) return [...slots];
  const [from, to] = PART_OF_DAY[part];
  const distance = (d: Date) => {
    const h = d.getHours() + d.getMinutes() / 60;
    return h < from ? from - h : h >= to ? h - to + 0.01 : 0;
  };
  const sorted = [...slots].sort((a, b) => distance(a) - distance(b) || a.getTime() - b.getTime());
  const inside = sorted.filter((d) => distance(d) === 0);
  return inside.length >= 3 ? inside : sorted.slice(0, Math.max(3, inside.length));
}

const SAME_HOUR = /(?:ב?אותה\s+(?:שעה|השעה)|באותו\s+זמן|same\s+time)/u;

const BARE_WEEKDAY = /(?:^|[\sבל])(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:$|[\s,?!.])/u;
const DATED = /\d{1,2}[./]\d{1,2}|הבא|הקרוב|שבוע|מחר|היום/u;

/**
 * "Move it to Wednesday" about a slot already proposed means the Wednesday of that slot's week (Sunday to Saturday),
 * not the nearest one: the day shifts by whole weeks into that week. Words with a date or "next" are left as read.
 */
export function inWeekOf(words: SlotWords, text: string, previous: Date | null, now: Date): SlotWords {
  if (!previous || (words.kind !== 'exact' && words.kind !== 'day') || !BARE_WEEKDAY.test(text) || DATED.test(text)) return words;
  const day = words.kind === 'exact' ? new Date(words.start) : new Date(`${words.date}T00:00:00`);
  const weekStart = new Date(previous.getFullYear(), previous.getMonth(), previous.getDate() - previous.getDay());
  const target = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + day.getDay());
  const shift = Math.round((target.getTime() - new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()) / 86_400_000);
  if (shift === 0) return words;
  const moved = new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift, day.getHours(), day.getMinutes());
  if (moved <= now) return words;
  if (words.kind === 'exact') return { kind: 'exact', start: moved };
  const date = `${moved.getFullYear()}-${String(moved.getMonth() + 1).padStart(2, '0')}-${String(moved.getDate()).padStart(2, '0')}`;
  return { ...words, date };
}

/** "Wednesday at the same time": the hour of the slot the request had, written out so the words resolve to it. */
export function withSameHour(text: string, previous: Date | null): string {
  if (!previous || !SAME_HOUR.test(text)) return text;
  const hh = String(previous.getHours()).padStart(2, '0');
  const mm = String(previous.getMinutes()).padStart(2, '0');
  return `${text.replace(SAME_HOUR, ' ').trim()} ב-${hh}:${mm}`;
}

/** "הכי מוקדם שיש", "מה שהכי קרוב", "ASAP": the customer wants the first free time, whatever the day (H4, A3). */
export const EARLIEST = /(?:הכי\s+מוקדם|מוקדם\s+ביותר|הכי\s+קרוב|מה\s+שהכי\s+קרוב|הראשון\s+שפנוי|asap|כמה\s+שיותר\s+מהר)/iu;
/** How far ahead the first free times are looked for. */
export const EARLIEST_DAYS = 21;

/** The days to look in for the earliest free times: from tomorrow, as YYYY-MM-DD in studio time. */
export function nextDays(now: Date, days = EARLIEST_DAYS): string[] {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

/** The first free start of each of the earliest days, at most `n`: a few real choices, not one day's hours. */
export function earliestOptions(free: readonly Date[], n = 3): Date[] {
  const out: Date[] = [];
  for (const slot of [...free].sort((a, b) => a.getTime() - b.getTime())) {
    if (out.some((o) => o.toDateString() === slot.toDateString())) continue;
    out.push(slot);
    if (out.length === n) break;
  }
  return out;
}
