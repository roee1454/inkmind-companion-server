/**
 * Signs of an infection or a reaction in a tattoo, in what the customer just wrote. A match is answered with a
 * fixed message that sends the customer to a doctor and hands the conversation to staff: the bot never judges
 * a medical case itself. Deliberately narrow, so a booking question that mentions an allergy is not caught.
 */
const MEDICAL_RISK = new RegExp(
  [
    'מוגלה',
    'מזוהם',
    'זיהום',
    'דלקת',
    'נפוח',
    'נפיחות',
    'אדמומיות',
    'חום גבוה',
    'יש לי חום',
    'קדחת',
    'ריח רע',
    '\\binfect',
    '\\bpus\\b',
    'swollen',
    'swelling',
    'fever',
  ].join('|'),
  'i',
);

export function detectMedicalRisk(text: string): boolean {
  return MEDICAL_RISK.test(text);
}
