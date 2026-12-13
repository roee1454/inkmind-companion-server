/**
 * Work the bot never prices or books as a regular session: a cover-up, a full or half back, a sleeve, a
 * full chest, or anything past 20 cm. Such a piece needs a consultation with the artist, so the bot hands
 * the conversation to staff instead of leaving the decision to the model. Deliberately narrow words: a
 * match is a handoff, so "גב" alone (a back pain remark) or a customer's height must not trigger it.
 */
export type BigPieceKind =
  'cover_up' | 'full_back' | 'sleeve' | 'full_chest' | 'over_20cm';

export const BIG_PIECE_LABELS: Record<BigPieceKind, string> = {
  cover_up: 'כיסוי של קעקוע קיים',
  full_back: 'גב מלא או חצי גב',
  sleeve: 'שרוול',
  full_chest: 'חזה מלא',
  over_20cm: 'קעקוע גדול מ-20 ס"מ',
};

export const MAX_REGULAR_SIZE_CM = 20;
/** Past this a number is a height or a distance, not the size of a tattoo. */
const MAX_TATTOO_SIZE_CM = 99;

const PATTERNS: ReadonlyArray<[BigPieceKind, RegExp]> = [
  [
    'cover_up',
    /קאבר|cover[\s-]?up|לכסות\s+(?:לי\s+)?(?:את\s+)?(?:ה)?(?:קעקוע|קעקועים|ישן|זה)|כיסוי\s+(?:ל|על\s+|של\s+)?(?:ה)?קעקוע/i,
  ],
  [
    'full_back',
    /(?:גב|הגב)\s+(?:מלא|שלם|כולו)|חצי\s+(?:ה)?גב|כל\s+ה?גב|(?:full|half)\s+back/i,
  ],
  ['sleeve', /שרוול|sleeve/i],
  ['full_chest', /חזה\s+(?:מלא|שלם|כולו)|full\s+chest/i],
];

const SIZE = /(\d+(?:[.,]\d+)?)\s*(?:ס["״'’]?מ|סמ|סנטימטר|cm)(?![א-תa-z])/gi;

function oversizedCm(text: string): boolean {
  for (const match of text.matchAll(SIZE)) {
    const cm = Number((match[1] ?? '').replace(',', '.'));
    if (cm > MAX_REGULAR_SIZE_CM && cm <= MAX_TATTOO_SIZE_CM) return true;
  }
  return false;
}

/** The first kind of big piece the text describes, or null. */
export function detectBigPiece(text: string): BigPieceKind | null {
  for (const [kind, pattern] of PATTERNS) {
    if (pattern.test(text)) return kind;
  }
  return oversizedCm(text) ? 'over_20cm' : null;
}
