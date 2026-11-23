/**
 * The studio's facts and fixed wording that more than one message needs, written once. The address
 * line and the piercing referral are settings (`Settings.locationText`, `Settings.piercingReferral`);
 * the health declaration texts live here so the bot, the quote and the form webhook say the same.
 * Pure: no Nest, no database.
 */

/** The address line of every booking message. */
export const locationLine = (locationText: string): string =>
  `📍 איפה: ${locationText}`;

/** The bot's rule for piercing enquiries: the studio does not book piercing through the bot. */
export const piercingReferralRule = (piercingReferral: string): string =>
  `פניות בנושא פירסינג: הסטודיו אינו מתאם פירסינג דרך הבוט. הפנה באדיבות ישירות ל${piercingReferral}.`;

/** Staff-facing: the quote or the health notice cannot go out without the form link. */
export const HEALTH_FORM_MISSING_FOR_STAFF =
  'טרם הוגדר קישור לטופס הצהרת בריאות בהגדרות הסטודיו (הגדרות מדיניות ותפעול).';

/** The bot's tool result when the form link is not set: the model tells the customer. */
export const HEALTH_FORM_MISSING_FOR_BOT =
  'טרם הוגדר קישור לטופס הצהרת בריאות במערכת — הודע ללקוח שהצוות יעביר לו קישור בהקדם.';

/** First line of the message a customer gets once the declaration form was received. */
export const HEALTH_RECEIVED_HEADLINE =
  'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅';

/** The health notice the bot sends in the chat (deterministic, never written by the model). */
export const healthNoticeChatText = (formUrl: string): string =>
  `📝 הצהרת בריאות:\nלפני שנוכל לשריין את התור במערכת, יש למלא הצהרת בריאות קצרה ומאובטחת בקישור הבא:\n${formUrl}\n\nמיד עם מילוי הטופס נמשיך לסגירת התור ביומן! 🙌`;

/** The health notice inside a price quote, followed by what comes next. */
export const healthNoticeQuoteLines = (formUrl: string): string[] => [
  '📝 לפני שריון התור, יש למלא הצהרת בריאות קצרה בקישור הבא:',
  formUrl,
];

const VALIDITY: Record<number, { summary: string; phrase: string }> = {
  0: {
    summary: 'תקף לתור הנוכחי בלבד (חובה לחדש בכל תור חדש)',
    phrase: 'לתור אחד בלבד',
  },
  3: { summary: 'תקף ל-3 חודשים מיום החתימה', phrase: 'ל-3 חודשים' },
  6: {
    summary: 'תקף לחצי שנה (6 חודשים) מיום החתימה',
    phrase: 'לחצי שנה',
  },
  12: { summary: 'תקף לשנה אחת מיום החתימה', phrase: 'לשנה אחת' },
  [-1]: {
    summary: 'ללא תפוגה (תקף לצמיתות לאחר חתימה ראשונה)',
    phrase: 'לצמיתות',
  },
};

/** How long a declaration holds, as a sentence for the bot's policy block. */
export function healthValiditySummary(validityMonths: number): string {
  return (
    VALIDITY[validityMonths]?.summary ??
    `תקף ל-${validityMonths} חודשים מיום החתימה`
  );
}

/** How long a declaration holds, as a phrase that follows "תקפה" in the customer card. */
export function healthValidityPhrase(
  validityMonths: number | undefined,
): string {
  if (validityMonths === undefined) return VALIDITY[6]!.phrase;
  const known = VALIDITY[validityMonths]?.phrase;
  if (known) return known;
  return validityMonths > 0
    ? `ל-${validityMonths} חודשים`
    : VALIDITY[6]!.phrase;
}
