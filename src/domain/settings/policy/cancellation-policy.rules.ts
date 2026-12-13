/**
 * The studio's cancellation and deposit policy, worded once. Customer-facing booking messages, the
 * bot's instructions and the settings screen all read from here, so changing the policy after the
 * studio's legal review is a one-file edit.
 *
 * The bot itself never tells a customer that their deposit is forfeited. Israeli consumer
 * protection law may entitle a customer who booked remotely (WhatsApp) to cancel with a refund
 * minus a capped fee, so whether a deposit is returned is decided by staff; the bot only says that
 * a staff member will follow up.
 */
export const DEPOSIT_NOTICE_HOURS = 168;

export function isShortNoticeForDeposit(
  hoursUntilAppointment: number,
): boolean {
  return hoursUntilAppointment < DEPOSIT_NOTICE_HOURS;
}

/**
 * The policy block included in quote, payment and confirmation messages to customers. The deposit rule
 * (one week) and the self-cancellation cutoff are two different clocks, so the lines go by how early the
 * customer cancels and never put "you may cancel until X" next to "the deposit is lost after Y".
 */
export function customerCancellationPolicyText(cutoffHours: number): string {
  const lines = [
    'מדיניות ביטולים:',
    '• ביטול יותר משבוע לפני התור — המקדמה עוברת לתור חדש או מוחזרת.',
    '• ביטול פחות משבוע לפני התור — המקדמה אינה מוחזרת.',
  ];
  if (cutoffHours > 0) {
    lines.push(
      `• ביטול ב-${cutoffHours} השעות האחרונות לפני התור מתבצע מול צוות הסטודיו.`,
    );
  }
  return lines.join('\n');
}

/** Appended to the bot's tool result whenever a cancelled appointment had a paid deposit. */
export const BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION =
  ' לגבי המקדמה: אל תקבע/י בעצמך אם היא מוחזרת או מחולטת. אמור/אמרי ללקוח בנעימות שנציג הסטודיו יחזור אליו בנושא המקדמה.';

/** One line for the staff notification, so the person deciding sees where the policy stands. */
export function depositStaffSummary(
  depositAmount: number | null,
  hoursUntilAppointment: number,
): string {
  if (depositAmount == null) return 'לא שולמה מקדמה';
  const window = isShortNoticeForDeposit(hoursUntilAppointment)
    ? 'ביטול פחות משבוע מראש: לפי המדיניות המקדמה אינה מוחזרת (לבדיקתך)'
    : 'ביטול מעל שבוע מראש: המקדמה להסדרה מול הלקוח';
  return `שולמה מקדמה (₪${depositAmount}) — ${window}`;
}
