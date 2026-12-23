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
  if (named.dayOfMonth && named.dayOfMonth !== date.getDate()) return `${toYmd(date)} is not the ${named.dayOfMonth} of its month, which the customer named.`;
  return null;
}
