import { toYmd } from '../../../../platform/common/time/date-utils.js';
import { readSlotWords } from '../../slots/slot.rules.js';
import { appointmentByWords } from '../words.rules.js';

// Which appointment the customer means, and the new time they ask to move it to.

export interface NamedAppointment {
  id: string;
  start?: Date;
  /** B-28: who it is for when it is not the customer. */
  participant?: string | null;
}

const POSSESSIVES = new Set(['שלי', 'שלך', 'של', 'את']);
const nameWords = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w && !POSSESSIVES.has(w))
    .map((w) => (w.length > 3 ? w.replace(/^ה/u, '') : w));

/** The same person said in fewer or more words: "שירן" and "חברה שלי שירן", "הבן שלי" and "הבן"; not "הבן הגדול" and "הבן הקטן". */
export function samePerson(a: string, b: string): boolean {
  const [x, y] = [nameWords(a), nameWords(b)].sort((p, q) => p.length - q.length) as [string[], string[]];
  return x.length > 0 && x.every((w) => y.includes(w));
}

/**
 * The one appointment a message about an existing one names: whose it is ("תבטל רק את של שירן"), else its day (B-23,
 * B-69). While `moving` one of several, a day that comes with another hour may be the new time, so it names none.
 */
export function appointmentNamed(list: readonly NamedAppointment[], who: string | null, text: string | null, moving = false): string | null {
  const theirs = who ? list.filter((a) => a.participant && samePerson(a.participant, who)) : [];
  if (theirs.length === 1) return theirs[0]!.id;
  const among = theirs.length ? theirs : [...list];
  const hit = appointmentByWords(among, text);
  return hit && moving && among.length > 1 && newSlotWords(text, among.find((a) => a.id === hit)?.start) ? null : hit;
}

/**
 * The time to move an appointment to, in the form `readSlotWords` reads, or null when the words only name the
 * appointment itself ("להזיז את התור של שישי"). An hour with no day is on the appointment's own day.
 */
export function newSlotWords(text: string | null | undefined, start?: Date): string | null {
  if (!text) return null;
  const words = readSlotWords(text, start ?? null);
  const own = start && toYmd(start);
  switch (words.kind) {
    case 'unknown':
      return null;
    case 'exact':
      if (words.start.getTime() === start?.getTime()) return null;
      return `${toYmd(words.start)} ${String(words.start.getHours()).padStart(2, '0')}:${String(words.start.getMinutes()).padStart(2, '0')}`;
    case 'day':
      if (words.date !== own) return text;
      if (!words.timeOfDay && words.fromHour === undefined) return null;
      return text.startsWith(words.date) ? text : `${words.date} ${text}`;
    default:
      return text;
  }
}
