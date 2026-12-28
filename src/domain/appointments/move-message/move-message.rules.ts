import type { AppointmentStatus } from '../../../generated/prisma/enums.js';
import { triggerSent } from '../../projects/lifecycle-trigger.rules.js';
import { ENGINE_TEMPLATES } from '../../whatsapp/engine-templates.rules.js';

// BC-199: what a customer hears when staff change their appointment. The message inside WhatsApp's 24 hours and the
// template after them say the same words (docs/runbooks/whatsapp-templates.md): change them together.

export type MoveLanguage = 'he' | 'en';

/**
 * Whether the customer heard of the change: `not_asked` when staff left the switch off or there is nothing to tell;
 * `window_closed` after WhatsApp's 24 hours when the template did not go out either; `no_conversation` for a customer
 * who never wrote; `blocked` for a blocked one; `failed` when WhatsApp refused the message.
 */
export const CUSTOMER_TOLD = ['sent', 'not_asked', 'window_closed', 'no_conversation', 'blocked', 'failed'] as const;
export type CustomerTold = (typeof CUSTOMER_TOLD)[number];

interface Told {
  status: AppointmentStatus;
  startTime: Date;
  staffId: string | null;
  lifecycleSent: unknown;
}

const STANDS: ReadonlySet<AppointmentStatus> = new Set(['pending', 'confirmed']);

/**
 * What an edit of staff means for the customer: another artist in place of the one they had (they are asked whether it
 * suits them, also when the time changed with it), another time, or nothing. A cancellation, a no-show and an appointment
 * that is confirmed now have messages of their own, and one that is over is a correction of the record.
 */
export function moveNews(before: Told, after: Told, now = new Date()): 'artist' | 'time' | null {
  if (!STANDS.has(before.status) || !STANDS.has(after.status) || after.startTime <= now) return null;
  // "Your appointment is booked" goes out now for the first time, with the time and the artist it has (BC-192).
  if (after.status === 'confirmed' && before.status === 'pending' && !triggerSent(before.lifecycleSent, 'booking_confirmed')) return null;
  if (before.staffId && after.staffId && before.staffId !== after.staffId) return 'artist';
  return before.startTime.getTime() === after.startTime.getTime() ? null : 'time';
}

const DAYS = {
  he: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
} as const;

/** The day ("חמישי 24.12", with the year when it is not this one) and the hour, in studio time (the process runs in the studio timezone). */
export function dayAndTime(start: Date, language: MoveLanguage, now = new Date()): { day: string; time: string } {
  const year = start.getFullYear() === now.getFullYear() ? '' : `.${start.getFullYear()}`;
  return {
    day: `${DAYS[language][start.getDay()]!} ${start.getDate()}.${start.getMonth() + 1}${year}`,
    time: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
  };
}

export interface MoveMessageInput {
  news: 'artist' | 'time';
  language: MoveLanguage;
  name: string | null;
  artistName: string | null;
  previousArtist: string | null;
  start: Date;
  timeChanged: boolean;
  now?: Date;
}

export interface MoveMessageText {
  text: string;
  template: { name: string; params: string[]; language: MoveLanguage };
}

export function moveMessage(input: MoveMessageInput): MoveMessageText {
  const { language, news } = input;
  const en = language === 'en';
  const name = input.name?.trim() || null;
  const { day, time } = dayAndTime(input.start, language, input.now);
  const studio = en ? 'the studio' : 'הסטודיו';
  const artist = input.artistName || studio;
  // The bot's own fallback for a customer with no name: Meta refuses an empty parameter.
  const called = name ?? (en ? 'there' : 'לך');
  const hi = `${en ? 'Hi' : 'היי'}${name ? ` ${name}` : ''} ✨`;

  if (news === 'time')
    return {
      text: en
        ? `${hi}\nYour appointment was moved. The new time is ${day} at ${time} with ${artist}.\nIf it doesn't suit you, just reply here and I'll find you another time 🖤`
        : `${hi}\nהתור שלך הוזז. המועד החדש: יום ${day} בשעה ${time} אצל ${artist}.\nאם המועד הזה לא מתאים לך, אפשר לענות כאן ואמצא לך מועד אחר 🖤`,
      template: { name: ENGINE_TEMPLATES.moved, params: [called, day, time, artist], language },
    };

  const previous = input.previousArtist || studio;
  const at = input.timeChanged ? `${time} ${en ? '(new time)' : '(מועד חדש)'}` : time;
  return {
    text: en
      ? `${hi}\nThere is a change in your appointment: it will be with ${artist} instead of ${previous}, on ${day} at ${at}.\nIs that OK with you? Just reply here 🖤`
      : `${hi}\nיש שינוי בתור שלך: הוא יהיה אצל ${artist} במקום אצל ${previous}, ביום ${day} בשעה ${at}.\nזה בסדר מבחינתך? אפשר לענות כאן 🖤`,
    template: { name: ENGINE_TEMPLATES.artistChanged, params: [called, artist, previous, day, at], language },
  };
}
