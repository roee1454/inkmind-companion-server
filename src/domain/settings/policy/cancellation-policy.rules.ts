/**
 * The studio's cancellation and deposit policy, worded once for the staff actions' customer messages.
 * The bot never tells a customer that their deposit is forfeited: whether a deposit is returned is staff's
 * call (Israeli consumer protection law may entitle a remote booking to a refund minus a capped fee).
 */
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
