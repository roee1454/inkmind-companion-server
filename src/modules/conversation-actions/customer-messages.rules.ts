import {
  formatDurationHebrew,
  weekdayDateTimeLabel,
} from '../../common/time/date-utils.js';
import type { AppointmentFacts } from '../scheduling/appointment-facts.js';
import { locationLine } from '../settings/studio-copy.js';

/**
 * The fixed WhatsApp texts staff actions send on the studio's behalf. Deterministic on purpose: the model
 * never words a payment, a confirmation or a rejection.
 */

export const isSketchAppointment = (a: Pick<AppointmentFacts, 'kind'>) =>
  a.kind === 'consultation';

/** The summary sent when staff confirmed the deposit: the booking is now official. */
export function depositConfirmedMessage(
  a: AppointmentFacts,
  locationText: string,
): string {
  const duration = formatDurationHebrew(a.durationMinutes);
  const withArtist = a.staffName ? ` עם ${a.staffName}` : '';
  if (isSketchAppointment(a)) {
    return [
      'איזה כיף, המקדמה נקלטה בהצלחה והתור שלך נקבע רשמית! 🎉',
      '',
      `🗓 מועד: ${weekdayDateTimeLabel(a.startTime)}${withArtist}`,
      `⏱ משך משוער: ${duration}`,
      `💳 מקדמה ששולמה: ₪${a.depositAmount} (תקוזז מעלות הקעקוע)`,
      locationLine(locationText),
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
    `🗓 מועד: ${weekdayDateTimeLabel(a.startTime)}${withArtist}`,
    `⏱ משך משוער: ${duration}`,
    `💰 מחיר: ${priceLabel} (שולמה מקדמה ע״ס ₪${a.depositAmount})`,
    locationLine(locationText),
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
export const manualConfirmMessage = (locationText: string): string =>
  [
    'איזה כיף, התור שלך נקבע רשמית! 🎉',
    '',
    locationLine(locationText),
    'מחכים לראותך בסטודיו!',
  ].join('\n');

export const CANCELLATION_CONFIRMED_MESSAGE = 'התור בוטל במערכת לבקשתך.';

export const healthLinkReminderMessage = (formUrl: string) =>
  [
    'היי! תזכורת למילוי הצהרת הבריאות לקראת התור: 📝',
    '',
    'קישור למילוי קצר בדיגיטל:',
    formUrl,
    '',
    'לאחר המילוי נוכל להעביר פרטי תשלום ולנעול את התור ביומן!',
  ].join('\n');
