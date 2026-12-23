import { DAY_NAMES } from '../../../domain/booking-requests/datetime/hebrew-lexicon.rules.js';
import { extractTimeDetails } from '../../../domain/booking-requests/datetime/time-extraction.rules.js';
import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { readSlotWords, type SlotWords } from '../slots/slot.rules.js';
import type { Interpretation } from './interpretation.rules.js';

// BC-094: the model reads which day or stretch of days the words mean, seeing the whole sentence and a calendar; the
// code checks it. Where the code reads the same days, the words stand as written. Where it reads nothing or something
// else, the model's dates are handed on without an exact hour, so the bot shows them with their free hours and the
// customer picks: nothing is booked on the model's word.

const CALENDAR_DAYS = 60;
const MAX_AHEAD_DAYS = 365;
const MAX_STRETCH_DAYS = 62;
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = 'ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר';

/** "2026-12-23 Wednesday", today and the days after it, so the model looks a date up instead of counting. */
export function calendarLines(today: Date): string[] {
  return Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i)).map((d) => `${toYmd(d)} ${WEEKDAYS_EN[d.getDay()]}`);
}

/**
 * Words that stay the code's: read against the slot being talked about, "the earliest", or a holiday, which the
 * code finds in the Hebrew calendar and the model's calendar does not show.
 */
const THE_CODES = /אותו\s+(?:ה)?יום|כמו\s+קודם|(?:שעה|שעתיים)\s+(?:אחרי|לפני|קודם|מאוחר|מוקדם|יותר)|מוקדם\s+שיש|(?:^|\s)[בלמ]?ה?חג|פסח|סוכות/u;
/** "אחרי שלישי", "כל יום חוץ משישי": the day named is not the day meant. */
const NOT_THAT_DAY = /אחרי|לפני|חוץ|(?:^|\s)לא(?:\s|$)/u;
/** A weekday word; "ראשון בינואר" (the first) and "שני שבועות" (two) are not one. */
const WEEKDAY = new RegExp(`(?:^|\\s)[בלה]?-?(${DAY_NAMES.join('|')})(?=\\s|$|,)(?!\\s+(?:[בל]?(?:${MONTHS})|שבועות|ימים|חודשים))`, 'gu');
/** "ה-15", "5.1": the day of the month, written out. */
const MONTH_DAY = /(?:^|\s)(?:[בלמ]?ה-?\s?(\d{1,2})(?![\d:])|(\d{1,2})[./]\d{1,2})/u;

/** A single day must be the weekday and the day of the month the words name. */
function agrees(words: string, date: Date): boolean {
  if (NOT_THAT_DAY.test(words)) return true;
  const named = [...words.matchAll(WEEKDAY)].map((m) => DAY_NAMES.indexOf(m[1]!));
  if (named.length && !named.includes(date.getDay())) return false;
  const day = MONTH_DAY.exec(words);
  return !day || Number(day[1] ?? day[2]) === date.getDate();
}

const isDate = (ymd: string) => /^\d{4}-\d{2}-\d{2}$/u.test(ymd) && toYmd(fromYmd(ymd)) === ymd;

/**
 * What is wrong with the days the model worked out for these words, or null. The sentence goes back to the model
 * (BC-095), so it says what to fix.
 */
export function modelDateProblem(words: string, from: string, to: string, saidAt: Date): string | null {
  const today = toYmd(saidAt);
  for (const ymd of [from, to]) {
    if (!isDate(ymd)) return `${ymd} is not a date that exists (YYYY-MM-DD).`;
    if (ymd < today) return `${ymd} is before today (${today}). Check the year and the month.`;
    if (ymd > toYmd(addDays(saidAt, MAX_AHEAD_DAYS))) return `${ymd} is more than a year after today (${today}). Check the year.`;
  }
  if (to < from) return 'The last day is before the first day.';
  if (to > toYmd(addDays(fromYmd(from), MAX_STRETCH_DAYS))) return 'The stretch is longer than two months.';
  if (from === to && !agrees(words, fromYmd(from))) {
    return `${from} is a ${WEEKDAYS_EN[fromYmd(from).getDay()]}, which is not the weekday or day of the month that "${words}" names.`;
  }
  return null;
}

function sameDays(code: SlotWords, from: string, to: string): boolean {
  if (code.kind === 'exact') return from === to && toYmd(code.start) === from;
  if (code.kind === 'day') return from === to && code.date === from;
  return code.kind === 'range' && code.dates[0] === from && code.dates.at(-1) === to;
}

/** The part of the day or the earliest hour the words ask for, in words the date resolver reads. */
function hoursAsked(words: string): string {
  const { timeSlot, fromHour, timeOfDay } = extractTimeDetails(words);
  const hour = timeSlot ? Number(timeSlot.slice(0, 2)) : fromHour;
  // 1 to 7 after "אחרי" are read as afternoon hours, so an early hour is left to its part of the day.
  if (hour !== undefined && hour >= 8) return ` אחרי ${hour}`;
  if (!timeOfDay) return '';
  return { morning: ' בבוקר', noon: ' בצהריים', afternoon: ' אחה״צ', evening: ' בערב', night: ' בערב' }[timeOfDay];
}

const dotted = (ymd: string) => {
  const d = fromYmd(ymd);
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};

/** The reading, its time words replaced by the model's dates when the code does not read the same ones. */
export function withModelDate(reading: Interpretation, saidAt: Date): Interpretation {
  const { slotText, slotFrom } = reading;
  const slotTo = reading.slotTo ?? slotFrom;
  if (!slotText || !slotFrom || !slotTo || THE_CODES.test(slotText)) return reading;
  if (modelDateProblem(slotText, slotFrom, slotTo, saidAt)) return reading;
  const code = readSlotWords(slotText, saidAt);
  // Several separate days, a date that does not exist and an hour with no day are asked about, as the code does.
  if (code.kind === 'choices' || code.kind === 'no_such_date' || code.kind === 'hour_only' || sameDays(code, slotFrom, slotTo)) return reading;
  const days = slotFrom === slotTo ? dotted(slotFrom) : `${dotted(slotFrom)} עד ${dotted(slotTo)}`;
  return { ...reading, slotText: `${days}${hoursAsked(slotText)}` };
}
