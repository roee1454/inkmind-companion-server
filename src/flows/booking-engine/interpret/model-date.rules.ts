import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { readSlotWords } from '../slots/slot.rules.js';

const CALENDAR_DAYS = 60;
const MAX_AHEAD_DAYS = 365;
const MAX_STRETCH_DAYS = 62;
export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** "2026-12-23 Wednesday", today and the days after it, so the model looks a date up instead of counting. */
export function calendarLines(today: Date): string[] {
  return Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i)).map((d) => `${toYmd(d)} ${WEEKDAYS_EN[d.getDay()]}`);
}

/** What the customer named, to check the date against. */
export interface Named {
  weekday: (typeof WEEKDAYS_EN)[number] | null;
  dayOfMonth: number | null;
  /** The customer's own message. */
  said?: string;
  /** A day is already being talked about: a proposed time, or times that were offered. */
  dayOnTable?: boolean;
}

const MONTH_AFTER = /^\s*(?:[./]\s?\d|לחודש|[בל]?(?:ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר))/u;
const DAY_WORD = /(?<!\p{L})(?:ב|ל|ה)?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|מחר|מחרתיים)(?!\p{L})/u;

/**
 * BC-162: the hour a customer wrote as a bare number after "ב" ("ב-13", "ראשון ב15"), when the day is known
 * without it: named in the same message, or already on the table. With a month after it ("ב-13.1",
 * "ב-13 לחודש") the number is a date, and "ה-13" always is.
 */
export function bareHour(said: string, dayOnTable: boolean): number | null {
  for (const m of said.matchAll(/(?<![\p{L}\d])ב[-־–]?\s?(\d{1,2})(?!\d)/gu)) {
    const hour = Number(m[1]);
    if (hour > 23 || MONTH_AFTER.test(said.slice(m.index + m[0].length))) continue;
    if (dayOnTable || DAY_WORD.test(said)) return hour;
  }
  return null;
}

/**
 * What is wrong with the `slotText` the model worked out, or null. The sentence goes back to the model (BC-095),
 * so it says what to fix.
 */
export function modelSlotProblem(slot: string, named: Named, saidAt: Date): string | null {
  const [from, to] = slot.match(/\d{4}-\d{2}-\d{2}/gu) ?? [];
  if (slot.includes('..') && from && to && to < from) return 'The last day is before the first day.';
  const words = readSlotWords(slot);
  if (words.kind === 'unknown') return `"${slot}" is not in the form of slotText.`;
  if (words.kind === 'no_such_date') return `${words.said} is not a date that exists. Keep it only if the customer themselves named it.`;
  const today = toYmd(saidAt);
  for (const ymd of slot.match(/\d{4}-\d{2}-\d{2}/gu) ?? []) {
    if (ymd < today) return `${ymd} is before today (${today}). Check the year and the month.`;
    if (ymd > toYmd(addDays(saidAt, MAX_AHEAD_DAYS))) return `${ymd} is more than a year after today (${today}). Check the year.`;
  }
  if (slot.includes('..') && from && to && to > toYmd(addDays(fromYmd(from), MAX_STRETCH_DAYS))) return 'The stretch is longer than two months.';
  if (words.kind !== 'day' && words.kind !== 'exact') return null;
  const date = words.kind === 'day' ? fromYmd(words.date) : words.start;
  const weekday = WEEKDAYS_EN[date.getDay()]!;
  if (named.weekday && named.weekday !== weekday) return `${toYmd(date)} is a ${weekday}, but the customer named ${named.weekday}.`;
  const hour = bareHour(named.said ?? '', named.dayOnTable ?? false);
  if (hour !== null && date.getDate() === hour && !(words.kind === 'exact' && words.start.getHours() % 12 === hour % 12)) {
    return `The customer wrote "ב-${hour}" with no month after it, and the day is known without it: that is the hour (${hour} o'clock), not the ${hour} of the month. Give the day being talked about at that hour.`;
  }
  if (named.dayOfMonth && named.dayOfMonth !== hour && named.dayOfMonth !== date.getDate()) return `${toYmd(date)} is not the ${named.dayOfMonth} of its month, which the customer named.`;
  return null;
}
