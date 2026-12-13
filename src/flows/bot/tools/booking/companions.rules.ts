import { formatHebrewDateDetails } from '../../../../domain/whatsapp/customer-text.rules.js';

/** Why a friend's session in a joint booking was not held. */
export type CompanionMiss =
  | 'consultation'
  | 'slot_taken'
  | 'outside_working_hours'
  | 'studio_closed'
  | 'date_in_past'
  | 'invalid_staff_id';

/** What happened to one more person's session in a booking made for two or three people together. */
export type CompanionOutcome =
  | {
      name: string;
      held: true;
      /** False when the same hold was already there (a repeated call): nothing new to tell. */
      isNew: boolean;
      type: 'tattoo' | 'sketch';
      artistName: string;
      dateYmd: string;
      timeSlot: string;
    }
  | { name: string; held: false; miss: CompanionMiss };

const MISS_TEXT: Record<CompanionMiss, string> = {
  consultation: ' כי עבודה כזאת דורשת קודם פגישת ייעוץ עם המקעקע',
  slot_taken: ' כי המועד הזה כבר תפוס',
  outside_working_hours: ' כי המועד הזה מחוץ לשעות העבודה של המקעקע',
  studio_closed: ' כי הסטודיו סגור בתאריך הזה',
  date_in_past: ' כי המועד כבר עבר',
  invalid_staff_id: '',
};

/**
 * The customer's message about the friends in a joint booking, one line per person, so nobody is left
 * believing a booking exists that does not. Null when there is nothing new to say.
 */
export function companionsMessage(outcomes: CompanionOutcome[]): string | null {
  const lines = outcomes.flatMap((o) => {
    if (!o.held)
      return [
        `את הבקשה של ${o.name} לא הצלחתי לרשום${MISS_TEXT[o.miss]}. העברתי את זה לצוות הסטודיו והם יחזרו אליך לגבי מועד.`,
      ];
    if (!o.isNew) return [];
    const { dayName, formattedDate } = formatHebrewDateDetails(
      o.dateYmd,
      o.timeSlot,
    );
    const what = o.type === 'sketch' ? 'לפגישת סקיצה' : 'לקעקוע';
    return [
      `רשמתי גם את הבקשה של ${o.name} ${what} (יום ${dayName} ה-${formattedDate} בשעה ${o.timeSlot} אצל ${o.artistName}). גם המועד הזה ייסגר רק אחרי אישור הצוות.`,
    ];
  });
  return lines.length > 0 ? lines.join('\n') : null;
}

/** The line about one person in the tool result; once the customer was told, the model must not add to it. */
export function companionToolLine(
  o: CompanionOutcome,
  customerTold: boolean,
): string {
  if (o.held) return `${o.name}: נקלט (בקשה ממתינה לאישור הצוות).`;
  return customerTold
    ? `${o.name}: לא נקבע (${o.miss}). הלקוח קיבל על כך הודעה והצוות עודכן; אל תאשר/י שנקבע.`
    : `${o.name}: לא נקבע (${o.miss}). הצוות עודכן. אמור/י ללקוח שהבקשה של ${o.name} לא נרשמה ושהצוות יחזור אליו לגבי מועד; אל תאשר/י שנקבע.`;
}
