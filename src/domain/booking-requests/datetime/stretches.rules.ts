import { addDays } from '../../../platform/common/time/date-utils.js';

// Stretches of days and holiday words the date resolver reads (date-resolution-engine.rules.ts).

/** The days of a stretch the customer named, from tomorrow on: this week, next week, the coming days, next month. */
export function stretchOf(expr: string, today: Date): { label: string; days: Date[] } | null {
  const between = (from: Date, to: Date) => {
    const days: Date[] = [];
    for (let d = from > today ? from : addDays(today, 1); d <= to; d = addDays(d, 1)) days.push(d);
    return days;
  };
  const sunday = addDays(today, -today.getDay());
  // "11.1.2027 עד 31.1.2027": the stretch the model read from the words (BC-094).
  const dates = /^(\d{1,2})\.(\d{1,2})\.(\d{4}) עד (\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(expr)?.slice(1).map(Number);
  if (dates) return { label: 'הטווח שביקשו', days: between(new Date(dates[2]!, dates[1]! - 1, dates[0]!), new Date(dates[5]!, dates[4]! - 1, dates[3]!)) };
  if (/^(?:ב?ה?שבוע\s+(?:ה)?בא)$/.test(expr)) return { label: 'שבוע הבא', days: between(addDays(sunday, 7), addDays(sunday, 13)) };
  if (/^(?:ב?ה?שבוע\s+ה?קרוב|ב?ימים\s+ה?קרובים)$/.test(expr)) return { label: 'השבוע הקרוב', days: between(today, addDays(today, 7)) };
  if (/^(?:ב?השבוע(?:\s+הזה)?|ב?שבוע\s+הזה)$/.test(expr)) {
    const days = between(today, addDays(sunday, 6));
    // Said on a Saturday: nothing is left of this week, so the coming one.
    return { label: 'השבוע', days: days.length ? days : between(addDays(sunday, 7), addDays(sunday, 13)) };
  }
  if (/^(?:ב?ה?חודש\s+(?:ה)?בא)$/.test(expr)) {
    const first = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return { label: 'חודש הבא', days: between(first, new Date(today.getFullYear(), today.getMonth() + 2, 0)) };
  }
  if (/^(?:ב?סוף\s+(?:ה)?חודש(?:\s+הזה)?)$/.test(expr)) {
    const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return { label: 'סוף החודש', days: between(addDays(last, -6), last) };
  }
  return null;
}

const HEBREW_DAY = new Intl.DateTimeFormat('en-u-ca-hebrew', { month: 'long', day: 'numeric' });

/** The next 23 Tishrei, the first day after the autumn holidays in Israel, when it is at most 120 days away. */
export function dayAfterTishreiHolidays(today: Date): Date | null {
  for (let i = 1; i <= 120; i++) {
    const d = addDays(today, i);
    const parts = HEBREW_DAY.formatToParts(d);
    if (parts.find((p) => p.type === 'month')?.value === 'Tishri' && parts.find((p) => p.type === 'day')?.value === '23') return d;
  }
  return null;
}
