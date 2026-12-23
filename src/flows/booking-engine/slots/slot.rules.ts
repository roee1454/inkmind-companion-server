import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';

// The code's side of choosing a slot (docs/bot-spec/01-booking-request.md, state 5). Local dates are
// studio dates: the process runs in the studio timezone. The model reads the customer's words into `slotText`
// (BC-096); the code only parses that fixed form, checks it and looks in the calendar.

export type TimeOfDay = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

export type SlotWords =
  | { kind: 'exact'; start: Date }
  | { kind: 'day'; date: string; timeOfDay?: TimeOfDay; fromHour?: number }
  | { kind: 'choices'; dates: string[]; timeOfDay?: TimeOfDay; fromHour?: number }
  /** A stretch of days: the earliest free days in it are offered. */
  | { kind: 'range'; dates: string[]; timeOfDay?: TimeOfDay; fromHour?: number }
  | { kind: 'earliest' }
  /** An hour with no day and no day talked about (B-37): the day is asked. */
  | { kind: 'hour_only' }
  /** 30.2: a date that does not exist (B-19). */
  | { kind: 'no_such_date'; said: string }
  | { kind: 'unknown' };

/** "2026-12-31", "2026-12-31 14:00", "2027-01-11..2027-01-31 evening", "2026-12-27|2026-12-29", "14:00", "earliest". */
const SLOT = /^(?<days>\d{4}-\d{2}-\d{2}(?:(?:\.\.|(?:\|\d{4}-\d{2}-\d{2})*\|)\d{4}-\d{2}-\d{2})?)?\s*(?:(?<time>(?:[01]\d|2[0-3]):[0-5]\d)|(?<part>morning|noon|afternoon|evening|night)|from (?<from>(?:[01]\d|2[0-3])):[0-5]\d)?$/u;
/** A stretch longer than this is cut: the earliest free days in it are what is offered. */
const MAX_RANGE_DAYS = 62;

const isRealDate = (ymd: string) => toYmd(fromYmd(ymd)) === ymd;

/**
 * The `slotText` the model wrote as a start, a day without an hour, a few candidate days, or nothing. An hour
 * with no day is read on `anchor`, the day being talked about.
 */
export function readSlotWords(text: string, anchor: Date | null = null): SlotWords {
  const value = text.trim();
  if (value === 'earliest') return { kind: 'earliest' };
  const g = SLOT.exec(value)?.groups;
  if (!value || !g) return { kind: 'unknown' };
  const hours = {
    ...(g.part ? { timeOfDay: g.part as TimeOfDay } : {}),
    ...(g.from ? { fromHour: Number(g.from) } : {}),
  };
  // An hour said with several days ("ראשון או שלישי ב־14:00") is the earliest hour on each of them.
  const fromTime = g.time ? { fromHour: Number(g.time.slice(0, 2)) } : {};
  const at = (day: Date) => {
    const [hh, mm] = g.time!.split(':').map(Number);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
  };
  if (!g.days) {
    if (!anchor) return { kind: 'hour_only' };
    return g.time ? { kind: 'exact', start: at(anchor) } : { kind: 'day', date: toYmd(anchor), ...hours };
  }
  const named = g.days.split(/\.\.|\|/u);
  const wrong = named.find((d) => !isRealDate(d));
  if (wrong) return { kind: 'no_such_date', said: `${Number(wrong.slice(8))}.${Number(wrong.slice(5, 7))}` };
  if (g.days.includes('..')) {
    const [from, to] = named as [string, string];
    const dates: string[] = [];
    for (let d = fromYmd(from); toYmd(d) <= to && dates.length < MAX_RANGE_DAYS; d = addDays(d, 1)) dates.push(toYmd(d));
    if (!dates.length) return { kind: 'unknown' };
    return { kind: 'range', dates, ...hours, ...fromTime };
  }
  if (named.length > 1) return { kind: 'choices', dates: named, ...hours, ...fromTime };
  if (g.time) return { kind: 'exact', start: at(fromYmd(named[0]!)) };
  return { kind: 'day', date: named[0]!, ...hours };
}

/** A `slotText` as staff read it: "31.12 ב־14:00", "11.1 עד 31.1 בערב". */
export function slotWordsLabel(text: string): string {
  const parts: Record<string, string> = { morning: 'בבוקר', noon: 'בצהריים', afternoon: 'אחה״צ', evening: 'בערב', night: 'בלילה' };
  return text
    .replace('earliest', 'הכי מוקדם שיש')
    .replace(/(\d{4})-(\d{2})-(\d{2})/gu, (_, _y, m, d) => `${Number(d)}.${Number(m)}`)
    .replace('..', ' עד ')
    .replace(/\|/gu, ' או ')
    .replace(/from (\d{2}:\d{2})/u, 'החל מ־$1')
    .replace(/(?<!מ־)\b(\d{2}:\d{2})$/u, 'ב־$1')
    .replace(/morning|noon|afternoon|evening|night/u, (w) => parts[w]!);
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
  const hours = partHours(part, fromHour);
  if (!hours) return [...slots];
  const { from, to } = hours;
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
  const hours = partHours(part, fromHour);
  if (!hours) return true;
  const { from, to } = hours;
  return slots.some((d) => {
    const h = d.getHours() + d.getMinutes() / 60;
    return h >= from && h < to;
  });
}

/** At most this many starts are offered for the days a customer named. */
const MAX_DAY_OPTIONS = 6;

/**
 * The starts offered for the days a customer named, the hours they asked for first. Each day gets its share,
 * so "ראשון או שלישי" never comes back as Sunday morning alone; a day with nothing in the hours asked for
 * is left out when another day has them.
 */
export function dayOptions(free: readonly Date[], part: TimeOfDay | undefined, fromHour?: number): Date[] {
  const byDay = new Map<string, Date[]>();
  for (const s of free) byDay.set(toYmd(s), [...(byDay.get(toYmd(s)) ?? []), s]);
  const all = [...byDay.values()];
  const inHours = all.filter((day) => hasPartOfDay(day, part, fromHour));
  const days = inHours.length ? inHours : all;
  const each = Math.max(1, Math.floor(MAX_DAY_OPTIONS / Math.max(1, days.length)));
  return days
    .flatMap((day) => preferPartOfDay(day, part, fromHour).slice(0, each))
    .sort((a, b) => a.getTime() - b.getTime())
    .slice(0, MAX_DAY_OPTIONS);
}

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
