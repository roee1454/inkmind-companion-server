/**
 * Marks that do not show on screen but split a word for a regex: zero-width spaces and joiners, bidi controls,
 * the soft hyphen, variation selectors. Pasted or forwarded WhatsApp text carries them often.
 */
const INVISIBLE =
  /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\uFE00-\uFE0F]/gu;
/** Hebrew points and cantillation; the maqaf, geresh and gershayim are kept (handled below). */
const HEBREW_POINTS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;
const ODD_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const DOUBLE_QUOTES = /[\u05F4\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]|''/g;
const SINGLE_QUOTES = /[\u05F3\u2018\u2019\u201A\u201B\u2032`\u00B4]/g;

/** Customer text in one spelling, so a keyword matches however the phone typed it. */
export function normalizeCustomerText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(HEBREW_POINTS, '')
    .replace(/־/g, '-')
    .replace(ODD_SPACES, ' ')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"');
}
