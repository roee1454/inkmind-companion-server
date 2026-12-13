import type { AppointmentKind } from '../../../generated/prisma/enums.js';
import {
  HEBREW_DAYS_LONG,
  formatDurationHebrew,
  minutesToTime,
} from '../../../platform/common/time/date-utils.js';
import { STUDIO_LOCATION_TEXT } from '../../../domain/whatsapp/customer-text.rules.js';

/**
 * The fixed WhatsApp texts staff actions send on the studio's behalf. Deterministic on purpose: the model
 * never words a payment, a confirmation or a rejection. Ported from the old `messages.ts` /
 * `messages.server.ts`, with the same wording.
 */

const LOCATION_LINE = `📍 איפה: ${STUDIO_LOCATION_TEXT}`;

export interface AppointmentFacts {
  startTime: Date;
  staffName: string | null;
  kind: AppointmentKind;
  durationMinutes: number;
  depositAmount: number | null;
  priceMin: number | null;
  priceMax: number | null;
  tattooDescription: string | null;
}

export const isSketchAppointment = (a: Pick<AppointmentFacts, 'kind'>) =>
  a.kind === 'consultation';

const whenOf = (start: Date) => ({
  dayName: HEBREW_DAYS_LONG[start.getDay()] || 'יום א׳',
  date: `${start.getDate()}.${start.getMonth() + 1}`,
  time: minutesToTime(start.getHours() * 60 + start.getMinutes()),
});

/** The summary sent when staff confirmed the deposit: the booking is now official. */
export function depositConfirmedMessage(a: AppointmentFacts): string {
  const { dayName, date, time } = whenOf(a.startTime);
  const duration = formatDurationHebrew(
    a.durationMinutes || (isSketchAppointment(a) ? 30 : 120),
  );
  const withArtist = a.staffName ? ` עם ${a.staffName}` : '';
  if (isSketchAppointment(a)) {
    return [
      'איזה כיף, המקדמה נקלטה בהצלחה והתור שלך נקבע רשמית! 🎉',
      '',
      `🗓 מועד: ${dayName}, ${date} בשעה ${time}${withArtist}`,
      `⏱ משך משוער: ${duration}`,
      `💳 מקדמה ששולמה: ₪${a.depositAmount} (תקוזז מעלות הקעקוע)`,
      LOCATION_LINE,
      '',
      'נשלח לך תזכורת מסודרת לפני המפגש. מחכים לראותך! ✨',
    ].join('\n');
  }
  const priceLabel =
    a.priceMin === a.priceMax
      ? `₪${a.priceMax}`
      : `₪${a.priceMin}–${a.priceMax}`;
  return [
    'איזה כיף, המקדמה נקלטה בהצלחה והתור שלך נקבע רשמית! 🎉',
    '',
    `🗓 מועד: ${dayName}, ${date} בשעה ${time}${withArtist}`,
    `⏱ משך משוער: ${duration}`,
    `💰 מחיר: ${priceLabel} (שולמה מקדמה ע״ס ₪${a.depositAmount})`,
    LOCATION_LINE,
    '',
    'נשלח לך תזכורת מסודרת לפני התור. נתראה בקרוב! ✨',
  ].join('\n');
}

/** The receipt could not be read: ask for a new one. */
export const RECEIPT_UNREADABLE_MESSAGE = [
  'היי, ניסינו לבדוק את צילום המסך אך האסמכתה אינה קריאה 🙏',
  'נשמח אם תוכל/י לשלוח כאן צילום מסך חדש וברור של אישור ההעברה, כדי שנוכל לנעול את התור סופית!',
].join('\n');

/** Staff confirmed the booking by hand. */
export const MANUAL_CONFIRM_MESSAGE = [
  'איזה כיף, התור שלך נקבע רשמית! 🎉',
  '',
  LOCATION_LINE,
  'מחכים לראותך בסטודיו!',
].join('\n');

export const CANCELLATION_CONFIRMED_MESSAGE = 'התור בוטל במערכת לבקשתך.';

/** A free sketch (no deposit): the health declaration closes the booking. */
export const FREE_SKETCH_CONFIRMED_MESSAGE = [
  'הצהרת הבריאות אושרה במערכת הסטודיו. פגישת הסקיצה מאושרת וסגורה ביומן! ✨',
  LOCATION_LINE,
  'מחכים לראותך בסטודיו.',
].join('\n');

/** A booking without a deposit (a session quoted with none): the health declaration closes it. */
export const NO_DEPOSIT_CONFIRMED_MESSAGE = [
  'הצהרת הבריאות אושרה במערכת הסטודיו. התור מאושר וסגור ביומן! ✨',
  LOCATION_LINE,
  'מחכים לראותך בסטודיו.',
].join('\n');

/** After the health declaration: the booking summary, then how to pay the deposit. */
export function healthConfirmedMessages(input: {
  appointment: AppointmentFacts | null;
  depositAmount: number;
  paymentInstructions: string | null;
  cancellationPolicyText: string;
}): [string, string] {
  const { appointment: a } = input;
  const start = a?.startTime ?? null;
  const when = start ? whenOf(start) : null;
  const whenLine =
    start && when
      ? `🗓 מועד: ${when.dayName}, ${when.date} בשעה ${when.time}${a?.staffName ? ` אצל ${a.staffName}` : ''}`
      : '';
  const durationLabel = formatDurationHebrew(a?.durationMinutes || 120);
  const priceRange =
    a?.priceMin && a.priceMax
      ? a.priceMin === a.priceMax
        ? `₪${a.priceMin}`
        : `₪${a.priceMin}–${a.priceMax}`
      : '';
  const isSketch = a ? isSketchAppointment(a) : false;

  const summary = [
    'איזה יופי, הצהרת הבריאות אושרה בהצלחה! ✅',
    '',
    'הנה סיכום פרטי התור לשריון:',
    whenLine,
    `⏱ משך משוער: ${durationLabel}.`,
    !isSketch && priceRange ? `💰 מחיר משוער: ${priceRange}.` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const payment = [
    `לשריון סופי של התור יש להעביר מקדמה בסך ₪${input.depositAmount}:`,
    input.paymentInstructions
      ? `\n📲 לתשלום (ביט / PayBox / העברה):\n${input.paymentInstructions}`
      : '',
    `\n${input.cancellationPolicyText}`,
    '\nלאחר ההעברה יש לשלוח כאן צילום מסך של האסמכתה ונועלים את התור!',
  ]
    .filter(Boolean)
    .join('\n');

  return [summary, payment];
}

export const healthLinkReminderMessage = (formUrl: string) =>
  [
    'היי! תזכורת למילוי הצהרת הבריאות לקראת התור: 📝',
    '',
    'קישור למילוי קצר בדיגיטל:',
    formUrl,
    '',
    'לאחר המילוי נוכל להעביר פרטי תשלום ולנעול את התור ביומן!',
  ].join('\n');
