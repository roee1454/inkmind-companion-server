/** Pure parsing of Hebcal.com's JSON (https://www.hebcal.com/hebcal). Credit Hebcal.com wherever this data is shown (CC BY). */

interface HebcalApiItem {
  title: string;
  date: string;
  hebrew?: string;
  category?: string;
}

export interface HebcalHoliday {
  /** English title, e.g. "Yom Kippur" or "Pesach I". */
  title: string;
  /** ISO date (YYYY-MM-DD) of this year's occurrence. */
  date: string;
  /** Hebrew title, e.g. "יום כיפור". */
  hebrew: string;
}

/**
 * Hebcal appends the Hebrew year to Rosh Hashana only ("ראש השנה 5787"). Left in, it breaks the
 * display and the grouping of the same holiday across years.
 */
export function stripHebrewYearSuffix(text: string): string {
  return text.replace(/\s+\d{4}$/, '').trim();
}

/** Keeps holiday entries (multi-day holidays arrive as one entry per day), drops postponed ones. */
export function parseHebcalResponse(data: {
  items?: HebcalApiItem[];
}): HebcalHoliday[] {
  return (data.items ?? [])
    .filter(
      (item) =>
        item.category === 'holiday' &&
        item.date &&
        !(item.hebrew ?? '').includes('נדחה'),
    )
    .map((item) => ({
      title: stripHebrewYearSuffix(item.title),
      date: item.date,
      hebrew: stripHebrewYearSuffix(item.hebrew ?? ''),
    }));
}
