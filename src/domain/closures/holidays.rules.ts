/** Pure rules for closing a holiday every year. No Nest or Prisma imports. */
import type { HebcalHoliday } from '../../integrations/hebcal/hebcal.parse.js';

/** One holiday for the picker, year-free: when it comes next and whether the studio closes for it. */
export interface HolidayEntry {
  key: string;
  title: string;
  hebrew: string;
  /** First closed day of the next occurrence, `YYYY-MM-DD`. */
  date: string;
  /** How many days in a row that occurrence closes the studio. */
  days: number;
  minor: boolean;
  closed: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date: string): number =>
  Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** The days of a holiday the studio closes on: every day Hebcal lists except the evening before it ("Erev"). */
export const closingDays = (
  holidays: readonly HebcalHoliday[],
): HebcalHoliday[] =>
  holidays
    .filter((h) => !h.isErev)
    .sort((a, b) => a.date.localeCompare(b.date));

/** The closing days of one holiday that are not behind `today`, in date order. */
export const upcomingClosingDays = (
  holidays: readonly HebcalHoliday[],
  key: string,
  today: string,
): HebcalHoliday[] =>
  closingDays(holidays.filter((h) => h.key === key)).filter(
    (h) => h.date >= today,
  );

/**
 * One entry per holiday, soonest first, whatever the year. `closedKeys` are the holidays the studio closes for;
 * a minor holiday is listed only when asked for or already closed, so it can be taken back.
 */
export function holidayEntries(
  holidays: readonly HebcalHoliday[],
  today: string,
  closedKeys: ReadonlySet<string>,
  includeMinor: boolean,
): HolidayEntry[] {
  const byKey = new Map<string, HebcalHoliday[]>();
  for (const h of holidays) byKey.set(h.key, [...(byKey.get(h.key) ?? []), h]);

  const entries: HolidayEntry[] = [];
  for (const [key, all] of byKey) {
    const upcoming = upcomingClosingDays(all, key, today);
    const first = upcoming[0];
    if (!first) continue;
    const minor = all.every((h) => h.isMinor);
    const closed = closedKeys.has(key);
    if (minor && !includeMinor && !closed) continue;
    let days = 1;
    while (
      upcoming[days] &&
      dayNumber(upcoming[days]!.date) - dayNumber(upcoming[days - 1]!.date) ===
        1
    )
      days += 1;
    entries.push({
      key,
      title: first.holidayTitle,
      hebrew: first.name,
      date: first.date,
      days,
      minor,
      closed,
    });
  }
  return entries.sort((a, b) => a.date.localeCompare(b.date));
}

/** The key of the holiday that falls on `date`, if one does: how closures made before keys existed are matched to a holiday. */
export const holidayKeyOnDate = (
  holidays: readonly HebcalHoliday[],
  date: string,
): string | undefined => holidays.find((h) => h.date === date)?.key;
