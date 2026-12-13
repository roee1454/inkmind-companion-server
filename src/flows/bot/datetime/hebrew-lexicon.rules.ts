/** Static Hebrew vocabulary tables used by the date-resolution engine (date-resolution-engine.ts)
 *  and its time-extraction helper (time-extraction.ts). Pure data, no logic. */

export const DAY_NAMES = [
  'ראשון',
  'שני',
  'שלישי',
  'רביעי',
  'חמישי',
  'שישי',
  'שבת',
];

/** A weekday as a word of its own, with the "יום" / "ב" a customer puts before it. */
export const WEEKDAY_WORD =
  /(?:^|\s)(?:ב?יום\s+)?ב?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?=\s|$)/;

export const HEBREW_MONTHS: Record<string, number> = {
  ינואר: 1,
  פברואר: 2,
  מרץ: 3,
  אפריל: 4,
  מאי: 5,
  יוני: 6,
  יולי: 7,
  אוגוסט: 8,
  ספטמבר: 9,
  אוקטובר: 10,
  נובמבר: 11,
  דצמבר: 12,
};

export const HEBREW_WORD_NUMBERS: Record<string, number> = {
  ראשון: 1,
  הראשון: 1,
  אחד: 1,
  האחד: 1,
  שני: 2,
  השני: 2,
  שניים: 2,
  שלישי: 3,
  השלישי: 3,
  שלושה: 3,
  רביעי: 4,
  הרביעי: 4,
  ארבעה: 4,
  חמישי: 5,
  החמישי: 5,
  חמישה: 5,
  שישי: 6,
  השישי: 6,
  שישה: 6,
  שביעי: 7,
  השביעי: 7,
  שבעה: 7,
  שמיני: 8,
  השמיני: 8,
  שמונה: 8,
  תשיעי: 9,
  התשיעי: 9,
  תשעה: 9,
  עשירי: 10,
  העשירי: 10,
  עשרה: 10,
  עשר: 10,
  עשרים: 20,
  העשרים: 20,
  שלושים: 30,
  השלושים: 30,
  'שלושים ואחד': 31,
  'השלושים ואחד': 31,
};

export const SPOKEN_HOURS: Record<string, number> = {
  אחת: 1,
  שתיים: 2,
  שתים: 2,
  שלוש: 3,
  ארבע: 4,
  חמש: 5,
  שש: 6,
  שבע: 7,
  שמונה: 8,
  תשע: 9,
  עשר: 10,
  'אחת עשרה': 11,
  'שתים עשרה': 12,
  'שתיים עשרה': 12,
};
