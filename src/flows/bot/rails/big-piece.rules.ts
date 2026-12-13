import type { Conversation } from '../../../generated/prisma/client.js';
import { normalizeCustomerText } from './burst.rules.js';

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

/** Where a match sits: the text before it, the text after it, and the clause (between punctuation) around it. */
interface MatchContext {
  before: string;
  after: string;
  clause: string;
}

/** "לא רוצה שרוול", "בלי קאבר": the customer says what they do not want. */
const NEGATED =
  /(?:^|[^א-ת])(?:לא|בלי|ללא|אין|not|no|don't|dont)\s+(?:(?:רוצה|רוצים|מעוניין|מעוניינת|מחפש|מחפשת|צריך|צריכה|בא\s+לי|want|need)\s+)?(?:[בהל]|a\s+)?$/i;
const negated = ({ before }: MatchContext) => NEGATED.test(before);

/** Covering a fresh tattoo while it heals (wrap, sun, cream), not covering an old one with a new piece. */
const AFTERCARE =
  /נ[י]?ילון|שמש|משחה|קרם|תחבושת|פלסטר|ביגוד|בגד|החלמה|מקלחת|עטיפה|עד\s+מתי|(?:צריך|צריכה|חייב|חייבת|להמשיך)\s+לכסות/;
const OLD_TATTOO = /ישן|ישנה|ישנים|קיים|קיימת|הקודם|הקודמת|מתחרט/;
const aftercare = ({ clause }: MatchContext) =>
  AFTERCARE.test(clause) && !OLD_TATTOO.test(clause);

/** The sleeve of a shirt: "מתחת לשרוול של החולצה", "בשרוול קצר". */
const CLOTHING_AFTER =
  /^(?:ים)?\s+(?:של\s+)?(?:ה)?(?:חולצה|חולצות|בגד|מעיל|ז'קט|סוודר|קפוצ'ון|קצר|קצרה|קצרים|ארוך|ארוכה|ארוכים)(?![א-ת])/;
const clothing = ({ before, after }: MatchContext) =>
  CLOTHING_AFTER.test(after) || /מתחת\s*[לה]?$/.test(before);

/** "קטן מ-25 ס"מ", "פחות מ-25": a limit below the size, not the size. */
const SMALLER_THAN =
  /(?:קטן|קטנה|פחות|לא\s+יותר|לא\s+גדול|לא\s+גדולה)\s*מ[-\s]?$|מתחת\s*ל[-\s]?$|(?:less|smaller)\s+than\s*$|under\s*$/i;

const PATTERNS: ReadonlyArray<
  [BigPieceKind, RegExp, (context: MatchContext) => boolean]
> = [
  ['cover_up', /קאבר|cover[\s-]?up/gi, negated],
  [
    'cover_up',
    /לכסות\s+(?:לי\s+)?(?:את\s+)?(?:ה)?(?:קעקוע|קעקועים|ישן|זה)|כיסוי\s+(?:ל|על\s+|של\s+)?(?:ה)?קעקוע/gi,
    (c) => negated(c) || aftercare(c),
  ],
  [
    'full_back',
    /(?:גב|הגב)\s+(?:מלא|שלם|כולו)|חצי\s+(?:ה)?גב(?![א-ת])|כל\s+ה?גב(?![א-ת])|(?:full|half)\s+back/gi,
    negated,
  ],
  ['sleeve', /שרוול|sleeve/gi, (c) => negated(c) || clothing(c)],
  ['full_chest', /חזה\s+(?:מלא|שלם|כולו)|full\s+chest/gi, negated],
];

const SIZE = /(\d+(?:[.,]\d+)?)\s*(?:ס["']?מ|סנטימטר|cm)(?![א-תa-z])/gi;

const CLAUSE_BREAKS = ['.', ',', '!', '?', ';', '\n'];

function contextOf(text: string, start: number, end: number): MatchContext {
  const clauseStart =
    Math.max(...CLAUSE_BREAKS.map((p) => text.lastIndexOf(p, start - 1))) + 1;
  const ends = CLAUSE_BREAKS.map((p) => text.indexOf(p, end)).filter(
    (i) => i >= 0,
  );
  return {
    before: text.slice(0, start),
    after: text.slice(end),
    clause: text.slice(
      clauseStart,
      ends.length ? Math.min(...ends) : undefined,
    ),
  };
}

function matchesUnexcluded(
  text: string,
  pattern: RegExp,
  excluded: (context: MatchContext) => boolean,
): boolean {
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    if (!excluded(contextOf(text, start, start + match[0].length))) return true;
  }
  return false;
}

function oversizedCm(text: string): boolean {
  for (const match of text.matchAll(SIZE)) {
    const cm = Number((match[1] ?? '').replace(',', '.'));
    if (cm <= MAX_REGULAR_SIZE_CM || cm > MAX_TATTOO_SIZE_CM) continue;
    if (!SMALLER_THAN.test(text.slice(0, match.index))) return true;
  }
  return false;
}

/** The first kind of big piece the text describes, or null. */
export function detectBigPiece(raw: string): BigPieceKind | null {
  const text = normalizeCustomerText(raw);
  for (const [kind, pattern, excluded] of PATTERNS) {
    if (matchesUnexcluded(text, pattern, excluded)) return kind;
  }
  return oversizedCm(text) ? 'over_20cm' : null;
}

/**
 * Staff handed the conversation back to the bot during this booking session: they have seen the request and
 * decided, so the customer's words no longer stop a booking until a new session starts.
 */
export function bigPieceClearedByStaff(
  conversation: Pick<Conversation, 'handedBackAt' | 'bookingSessionStartedAt'>,
): boolean {
  const { handedBackAt, bookingSessionStartedAt } = conversation;
  if (!handedBackAt) return false;
  return (
    !bookingSessionStartedAt ||
    handedBackAt.getTime() >= bookingSessionStartedAt.getTime()
  );
}
