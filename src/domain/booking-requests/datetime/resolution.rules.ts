import { toYmd } from '../../../platform/common/time/date-utils.js';
import { DAY_NAMES } from './hebrew-lexicon.rules.js';
import type { TimeOfDay } from './time-extraction.rules.js';

// The results of the date resolver (date-resolution-engine.rules.ts) and the small builders it uses.

export interface ResolvedDate {
  status: 'resolved';
  date: string; // YYYY-MM-DD, for tool calls
  dayName: string;
  spoken: string; // "ראשון, 26.7" — how to say it to the customer
  note?: string;
  timeOfDay?: TimeOfDay;
  timeSlot?: string; // "14:00" (HH:MM 24-hour format)
  /** "אחרי חמש": the earliest hour wanted. */
  fromHour?: number;
}

/** An hour or part of the day with no day at all ("ב־10", "בבוקר"): the day is the one talked about, or asked (B-37). */
export interface TimeOnly {
  status: 'time_only';
  timeSlot?: string;
  timeOfDay?: TimeOfDay;
  fromHour?: number;
}

export interface AmbiguousDate {
  status: 'ambiguous';
  message: string;
  /** A stretch of days ("בינואר", "שבוע הבא"): any of its days, the earliest free ones offered. */
  range?: boolean;
  /** A part of the day said with a stretch ("שבוע הבא בערב"). */
  timeOfDay?: TimeOfDay;
  fromHour?: number;
  candidates?: Array<{
    date: string;
    dayName: string;
    spoken: string;
    timeSlot?: string;
  }>;
}

export interface UnrecognizedDate {
  status: 'unrecognized';
  message: string;
  /** A date that does not exist ("30.2"), as the customer wrote it (B-19). */
  noSuchDate?: string;
}

export type DateResolution = ResolvedDate | AmbiguousDate | UnrecognizedDate | TimeOnly;

/** Whether day.month.year is a real date: 30.2 is not, and must never roll into March (B-19). */
export function realDate(year: number, month: number, day: number): boolean {
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export const noSuchDate = (day: number, month: number): UnrecognizedDate => ({
  status: 'unrecognized',
  message: `התאריך ${day}.${month} לא קיים — בקש מהלקוח תאריך אחר.`,
  noSuchDate: `${day}.${month}`,
});

export function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

export function describe(d: Date): { date: string; dayName: string; spoken: string } {
  const dayName = DAY_NAMES[d.getDay()] ?? '';
  return {
    date: toYmd(d),
    dayName,
    spoken: `${dayName}, ${d.getDate()}.${d.getMonth() + 1}`,
  };
}

export function resolved(
  d: Date,
  note?: string,
  timeOfDay?: TimeOfDay,
  timeSlot?: string,
): ResolvedDate {
  return {
    status: 'resolved',
    ...describe(d),
    ...(note ? { note } : {}),
    ...(timeOfDay ? { timeOfDay } : {}),
    ...(timeSlot ? { timeSlot } : {}),
  };
}
