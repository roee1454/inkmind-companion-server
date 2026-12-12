/** Pure parsing of Hebcal.com's JSON (https://www.hebcal.com/hebcal). Credit Hebcal.com wherever this data is shown (CC BY). */

interface HebcalApiItem {
  title: string;
  date: string;
  hebrew?: string;
  category?: string;
  subcat?: string;
  /** The holiday's page, `https://hebcal.com/h/<slug>-<year>?...`: the only id Hebcal gives. */
  link?: string;
}

export interface HebcalHoliday {
  /** English title of this day, e.g. "Yom Kippur" or "Pesach I". */
  title: string;
  /** ISO date (YYYY-MM-DD) of this year's occurrence. */
  date: string;
  /** Hebrew title of this day, e.g. "יום כיפור" or "פסח א׳". */
  hebrew: string;
  /** The holiday this day belongs to, the same in every year: `pesach`, `yom-kippur`, `chanukah`. */
  key: string;
  /** English name of the whole holiday, without the day ("Pesach"). */
  holidayTitle: string;
  /** Hebrew name of the whole holiday, without the day or the year ("פסח"). */
  name: string;
  /** The day before a holiday ("Erev Pesach"): a working day for most studios. */
  isErev: boolean;
  /** A minor holiday or fast (Hebcal's `min` set), not a major festival. */
  isMinor: boolean;
}

/**
 * Hebcal appends the Hebrew year to Rosh Hashana only ("ראש השנה 5787"). Left in, it breaks the
 * display and the grouping of the same holiday across years.
 */
export function stripHebrewYearSuffix(text: string): string {
  return text.replace(/\s+\d{4}$/, '').trim();
}

/**
 * Hebcal marks a fast that moves off Shabbat as "(נדחה)" (English "(observed)") with the brackets in the
 * wrong order ("(תשעה באב (נדחה"), and that entry is the day the fast is kept: Shabbat itself has none.
 */
const OBSERVED_HEBREW = /\s*\(?נדחה\)?/;

/** The Hebrew name of a whole holiday from one of its days: "פסח ג׳ (חוה״מ)" -> "פסח", "ערב יום כיפור" -> "יום כיפור". */
export function holidayNameHebrew(day: string): string {
  return stripHebrewYearSuffix(day)
    .replace(new RegExp(OBSERVED_HEBREW, 'g'), '')
    .split(':')[0]!
    .replace(/^[\s(]+/, '')
    .replace(/^ערב\s+/, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+[א-ת]׳$/, '')
    .replace(/\s+ת[א-ת]{1,3}״[א-ת]$/, '')
    .trim();
}

/** The English name of a whole holiday from one of its days: "Pesach III (CH''M)" -> "Pesach". */
export function holidayNameEnglish(day: string): string {
  return stripHebrewYearSuffix(day)
    .split(':')[0]!
    .replace(/^Erev\s+/, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+[IVX]+$/, '')
    .trim();
}

/**
 * The year-free id of a holiday. Hebcal's page slug ends in the year the holiday starts ("pesach-2027",
 * and Chanukah days in January carry the December year), so the year is cut off; without a link the English
 * name stands in.
 */
export function holidayKey(
  link: string | undefined,
  englishName: string,
): string {
  const slug = /\/h\/([a-z0-9-]+?)(?:-\d{4})?(?:[?#]|$)/i.exec(link ?? '')?.[1];
  return (
    slug?.toLowerCase() ??
    englishName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  );
}

/** Keeps holiday entries (multi-day holidays arrive as one entry per day). */
export function parseHebcalResponse(data: {
  items?: HebcalApiItem[];
}): HebcalHoliday[] {
  return (data.items ?? [])
    .filter((item) => item.category === 'holiday' && item.date)
    .map((item) => {
      const title = stripHebrewYearSuffix(item.title);
      const raw = stripHebrewYearSuffix(item.hebrew ?? '');
      const hebrew = OBSERVED_HEBREW.test(raw)
        ? `${holidayNameHebrew(raw)} (נדחה)`
        : raw;
      const holidayTitle = holidayNameEnglish(title);
      return {
        title,
        date: item.date,
        hebrew,
        key: holidayKey(item.link, holidayTitle),
        holidayTitle,
        name: holidayNameHebrew(item.hebrew ?? '') || holidayTitle,
        isErev: /^Erev\s/.test(title),
        isMinor: item.subcat !== undefined && item.subcat !== 'major',
      };
    });
}
