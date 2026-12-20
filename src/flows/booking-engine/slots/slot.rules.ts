import { resolveHebrewDateExpression } from '../../../domain/booking-requests/datetime/date-resolution-engine.rules.js';
import type { TimeOfDay } from '../../../domain/booking-requests/datetime/time-extraction.rules.js';

// The code's side of choosing a slot (docs/bot-spec/01-booking-request.md, state 5). Local dates are
// studio dates: the process runs in the studio timezone.

export type SlotWords =
  | { kind: 'exact'; start: Date }
  | { kind: 'day'; date: string; timeOfDay?: TimeOfDay; fromHour?: number }
  | { kind: 'choices'; dates: string[] }
  /** A stretch of days ("בינואר", "שבוע הבא בערב"): the earliest free days in it are offered. */
  | { kind: 'range'; dates: string[]; timeOfDay?: TimeOfDay; fromHour?: number }
  /** An hour with no day and no day talked about (B-37): the day is asked. */
  | { kind: 'hour_only' }
  /** "30.2": a date that does not exist (B-19). */
  | { kind: 'no_such_date'; said: string }
  | { kind: 'unknown' };

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * The customer's slot words as a start, a day without an hour, a few candidate days, or nothing. An hour
 * with no day is read on `anchor`, the day being talked about ("באותו יום ב־10", or after slots of one day).
 */
export function readSlotWords(text: string, now: Date, anchor: Date | null = null): SlotWords {
  const relative = anchor ? relativeToSlot(text, anchor) : null;
  if (relative) return { kind: 'exact', start: relative };
  const r = resolveHebrewDateExpression(text, now);
  if (r.status === 'time_only') {
    if (!anchor) return { kind: 'hour_only' };
    if (!r.timeSlot) return { kind: 'day', date: ymd(anchor), ...(r.timeOfDay ? { timeOfDay: r.timeOfDay } : {}), ...(r.fromHour !== undefined ? { fromHour: r.fromHour } : {}) };
    const [hh, mm] = r.timeSlot.split(':').map(Number);
    return { kind: 'exact', start: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), hh, mm) };
  }
  if (r.status === 'resolved') {
    if (!r.timeSlot)
      return { kind: 'day', date: r.date, ...(r.timeOfDay ? { timeOfDay: r.timeOfDay } : {}), ...(r.fromHour !== undefined ? { fromHour: r.fromHour } : {}) };
    const [y, m, d] = r.date.split('-').map(Number);
    const [hh, mm] = r.timeSlot.split(':').map(Number);
    return { kind: 'exact', start: new Date(y, m - 1, d, hh, mm) };
  }
  if (r.status === 'ambiguous' && r.candidates?.length && r.range)
    return { kind: 'range', dates: r.candidates.map((c) => c.date), ...(r.timeOfDay ? { timeOfDay: r.timeOfDay } : {}), ...(r.fromHour !== undefined ? { fromHour: r.fromHour } : {}) };
  if (r.status === 'ambiguous' && r.candidates?.length) return { kind: 'choices', dates: r.candidates.map((c) => c.date) };
  if (r.status === 'unrecognized' && r.noSuchDate) return { kind: 'no_such_date', said: r.noSuchDate };
  return { kind: 'unknown' };
}

const SHIFT_AMOUNT: Record<string, number> = { 'רבע שעה': 15, 'חצי שעה': 30, שעה: 60, 'שעה וחצי': 90, שעתיים: 120 };
const SHIFT = /(רבע\s+שעה|חצי\s+שעה|שעה\s+וחצי|שעתיים|שעה)\s+(אחרי|אחר\s+כך|מאוחר\s+יותר|יותר\s+מאוחר|לפני|קודם|מוקדם\s+יותר|יותר\s+מוקדם)/u;

/** "חצי שעה אחרי", "שעה קודם": a shift from the slot talked about (B-43). */
export function relativeToSlot(text: string, slot: Date): Date | null {
  const m = SHIFT.exec(text);
  if (!m?.[1] || !m[2]) return null;
  const minutes = SHIFT_AMOUNT[m[1].replace(/\s+/gu, ' ')] ?? 0;
  const later = /אחרי|אחר|מאוחר/u.test(m[2]);
  return new Date(slot.getTime() + (later ? 1 : -1) * minutes * 60_000);
}

export type SlotRuleProblem = 'past' | 'same_day' | 'beyond_horizon';

export type SlotProblem = SlotRuleProblem | 'closed' | 'outside_hours' | 'taken' | 'artist_unknown';

export interface SlotCheck {
  /** The verdict the booking request machine reads (`slotCheck`). */
  check: 'ok' | 'taken' | 'invalid';
  problem: SlotProblem | null;
  /** Up to three free slots closest to the one asked for (R23). */
  alternatives: Date[];
  /** Past the booking horizon: the last day that can be booked, as d.m (B-40). */
  lastDay?: string;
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
  const sorted = [...free].sort((a, b) => score(a) - score(b) || a.getTime() - b.getTime());
  // Three real choices, not one stretch: starts closer than an hour to one already picked come last (B-41).
  const picked: Date[] = [];
  for (const d of sorted) if (picked.length < n && !picked.some((p) => Math.abs(p.getTime() - d.getTime()) < 60 * 60_000)) picked.push(d);
  for (const d of sorted) if (picked.length < n && !picked.includes(d)) picked.push(d);
  return picked.sort((a, b) => a.getTime() - b.getTime());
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

/** The hours of the day the customer said ("בערב" 18 to 22, "אחרי חמש" 17 to the end), or none. */
export function partHours(part: TimeOfDay | undefined, fromHour?: number): { from: number; to: number } | undefined {
  if (fromHour !== undefined) return { from: fromHour, to: 24 };
  if (!part) return undefined;
  const [from, to] = PART_OF_DAY[part];
  return { from, to };
}

/**
 * Free slots for a day with a part named ("בצהריים"): the ones in that part, and when fewer than three, the
 * closest others to make three; no part named keeps them all.
 */
export function preferPartOfDay(slots: readonly Date[], part: TimeOfDay | undefined, fromHour?: number): Date[] {
  if (!part) return [...slots];
  const [from, to] = fromHour !== undefined ? [fromHour, 24] : PART_OF_DAY[part];
  const distance = (d: Date) => {
    const h = d.getHours() + d.getMinutes() / 60;
    return h < from ? from - h : h >= to ? h - to + 0.01 : 0;
  };
  const sorted = [...slots].sort((a, b) => distance(a) - distance(b) || a.getTime() - b.getTime());
  const inside = sorted.filter((d) => distance(d) === 0);
  return inside.length >= 3 ? inside : sorted.slice(0, Math.max(3, inside.length));
}

/** Whether any of the slots is in the part of the day asked for ("שישי בערב" with only morning free is not, B-38). */
export function hasPartOfDay(slots: readonly Date[], part: TimeOfDay | undefined, fromHour?: number): boolean {
  if (!part) return true;
  const [from, to] = fromHour !== undefined ? [fromHour, 24] : PART_OF_DAY[part];
  return slots.some((d) => {
    const h = d.getHours() + d.getMinutes() / 60;
    return h >= from && h < to;
  });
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
