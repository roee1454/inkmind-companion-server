import { normalizeCustomerText } from '../rails/burst.rules.js';

/**
 * Signs of an infection or a reaction in a tattoo, in what the customer just wrote. A match is answered with a
 * fixed message that sends the customer to a doctor and hands the conversation to staff: the bot never judges
 * a medical case itself. Deliberately narrow, so a booking question that mentions an allergy is not caught.
 */
const HEBREW_LETTER = '\\u05D0-\\u05EA';
/** A Hebrew word that starts with `stem`, after up to three one-letter prefixes (ו, ה, ש...), never inside another word. */
const word = (stem: string) =>
  `(?<![${HEBREW_LETTER}])[והבלמשכ]{0,3}(?:${stem})`;
/** A body temperature that is a fever, as people write it. */
const FEVER_DEGREES = '(?:3[7-9]|4[0-2])(?:[.,]\\d)?';

const MEDICAL_RISK = new RegExp(
  [
    word('מוגל'),
    word('מזוהם|זיהום|זוהם|הזדהם|מזדהם'),
    word('דלקת|מודלק'),
    // "נדלק" alone, never "נדלקתי" (slang for loving a design).
    `${word('נדלק')}(?:ה)?(?![${HEBREW_LETTER}])`,
    word('נפוח|נפיחות|התנפח|מתנפח'),
    word('אדמומיות'),
    word('אדום\\s+וחם|אדומה\\s+וחמה|חם\\s+ואדום|חם\\s+למגע'),
    word('שלפוחי'),
    word('מפריש'),
    `נוזל\\s+(?:צהוב|ירוק|עכור|סמיך|מוגלתי)`,
    `יוצא\\s+(?:ממנו|ממנה|ממני|לי)\\s+נוזל`,
    'חום\\s+גבוה',
    'יש\\s+לי\\s+חום',
    `${FEVER_DEGREES}\\s*(?:מעלות\\s+)?חום`,
    `חום\\s+(?:של\\s+)?${FEVER_DEGREES}(?!\\d)`,
    'קדחת',
    'ריח\\s+רע',
    '\\binfect',
    '\\binflam',
    '\\bpus\\b',
    '\\booz(?:e|es|ing)\\b',
    'blister',
    'swollen',
    'swelling',
    'fever',
  ].join('|'),
  'i',
);

export function detectMedicalRisk(text: string): boolean {
  return MEDICAL_RISK.test(normalizeCustomerText(text));
}
