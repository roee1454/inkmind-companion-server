import { toYmd } from '../../../platform/common/time/date-utils.js';
// What the customer's words name without the model: an artist, an appointment, the language it is written in.

type Artist = { id: string; name: string };

/**
 * The one artist a word of the text names (G3). Only a word that is a name: an exact name, or one letter apart
 * from a name of four letters or more, and never an everyday word ("רואה" is not רואי, "לוח" is not לוי; B-55).
 */
export function artistInText(artists: Artist[], text: string): string | null {
  const ids = new Set(
    text
      .split(/\s+/u)
      .map((w) => w.replace(/[^\p{L}]/gu, ''))
      .filter((w) => w.length >= 3 && !NOT_NAMES.has(w))
      .map((w) => artistByName(artists, w))
      .filter((id): id is string => id !== null),
  );
  return ids.size === 1 ? [...ids][0]! : null;
}

/** Everyday words one letter from common Israeli names, which a message is full of. */
const NOT_NAMES = new Set(['רואה', 'רואים', 'כאן', 'לוח', 'כהה', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'ראשון', 'בוקר', 'ערב', 'מחר', 'היום', 'אחרי', 'לפני', 'טוב', 'יופי', 'סבבה', 'אחלה', 'תודה', 'מעולה', 'אוקיי', 'קטן', 'גדול', 'יד', 'רגל', 'גב']);

/** The languages the bot speaks: Hebrew, and English for customers who don't read Hebrew (B-58, Roee 2026-12-16). */
export type Language = 'he' | 'en';

/**
 * The language a message is written in: Hebrew as soon as it has a Hebrew letter (Israelis mix in English and
 * Russian words), `other` for Russian, Arabic or any other script the bot doesn't speak, English for a real English
 * sentence, and null for a message too short to tell ("ok", "cool", "14:00").
 */
export function languageOf(text: string): Language | 'other' | null {
  if (/[\u0590-\u05FF]/u.test(text)) return 'he';
  const otherScript = (text.match(/[^\P{L}\p{Script=Latin}]/gu) ?? []).length;
  if (otherScript >= 8) return 'other';
  const latinWords = (text.match(/[A-Za-z]{2,}/gu) ?? []).length;
  return latinWords >= 4 ? 'en' : null;
}

/**
 * The language the customer's latest messages tell, so "ok thanks" in an English conversation tells nothing and
 * the conversation's language stands. Null when nothing tells, and for a language the bot doesn't speak (staff
 * answer those; D9).
 */
export function toldLanguage(customerTexts: readonly string[]): Language | null {
  for (let i = customerTexts.length - 1; i >= 0; i--) {
    const language = languageOf(customerTexts[i]!);
    if (language) return language === 'other' ? null : language;
  }
  return null;
}

const WEEKDAY_WORDS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/**
 * The one appointment a customer's words name: its weekday ("את של שישי") or its date ("ה־25.12"). With two
 * appointments, "cancel Friday's" is about Friday's, not "which one?" again (B-23, B-69).
 */
export function appointmentByWords(appointments: { id: string; start?: Date }[], text: string | null): string | null {
  if (!text) return null;
  const hits = appointments.filter((a) => {
    if (!a.start) return false;
    const day = WEEKDAY_WORDS[a.start.getDay()]!;
    const date = `${a.start.getDate()}.${a.start.getMonth() + 1}`;
    const dayHit = new RegExp(`(?<!\\p{L})(?:ב|של |ה|ל)?(?:יום )?${day}(?!\\p{L})`, 'u').test(text);
    const dateHit = new RegExp(`(?<!\\d)${date.replace('.', '[./]')}(?!\\d)`, 'u').test(text);
    // BC-096: the model's `slotText` carries the date itself.
    return dayHit || dateHit || text.startsWith(toYmd(a.start));
  });
  return hits.length === 1 ? hits[0]!.id : null;
}

export function artistByName(artists: Artist[], name: string): string | null {
  const n = name.trim().toLowerCase();
  const parts = (a: { name: string }) => a.name.trim().toLowerCase().split(/\s+/u);
  // A whole name or a whole part of one ("רואי" of "רואי חיילי"), never a few letters inside a name.
  const exact = artists.find((a) => a.name.trim().toLowerCase() === n) ?? artists.find((a) => parts(a).includes(n) || (n.includes(' ') && a.name.toLowerCase().includes(n)));
  if (exact) return exact.id;
  // G3: a name spelled another way ("רועי" for "רואי חיילי"), when only one artist is that close; short words are too risky (B-55).
  const word = n.replace(/[^\p{L}]/gu, '');
  if (word.length < 3) return null;
  // Three letters only as a name without its vowel letter ("נעם" for "נועם").
  const near = (part: string) => (word.length >= 4 ? oneEditApart(part, word) : part.length === 4 && [...part].some((c, i) => 'וי'.includes(c) && part.slice(0, i) + part.slice(i + 1) === word));
  const close = artists.filter((a) => a.name.toLowerCase().split(/\s+/u).some((part) => near(part.replace(/[^\p{L}]/gu, ''))));
  return close.length === 1 ? close[0]!.id : null;
}

/** The two words differ by at most one letter added, dropped or changed. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a.length < 3) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const tail = (x: string, y: string) => x === y;
  return tail(a.slice(i + 1), b.slice(i + 1)) || tail(a.slice(i), b.slice(i + 1)) || tail(a.slice(i + 1), b.slice(i));
}
