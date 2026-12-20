// BC-089: the studio's FAQ is a knowledge base searched by score. An entry answers a customer's question only when
// its words cover the question well enough; below the threshold the question is not answered from the FAQ and goes
// to the parked-question flow (staff), never to an answer the bot makes up.
// Hebrew is matched by a light skeleton of each word (no prefixes, final letters, vowel letters) so "באשראי" meets
// "אשראי" and "להחלים" meets "החלמה", then by trigram similarity for what is left.

export interface FaqEntry {
  question: string;
  answer: string;
}

/** An entry whose words cover less of the question than this is not an answer to it. */
export const FAQ_MIN_SCORE = 0.5;
/** The interpreter named no entry: the best one is taken only when it covers the question this well. */
export const FAQ_SURE_SCORE = 0.8;

const FINALS: Record<string, string> = {
  ך: 'כ',
  ם: 'מ',
  ן: 'נ',
  ף: 'פ',
  ץ: 'צ',
};
const PREFIX = new Set(['ו', 'ה', 'ב', 'כ', 'ל', 'מ', 'ש']);

const STOP = new Set(
  [
    'אפשר',
    'האם',
    'מה',
    'איך',
    'יש',
    'אני',
    'אתה',
    'את',
    'של',
    'על',
    'עם',
    'זה',
    'זאת',
    'לי',
    'אם',
    'או',
    'גם',
    'כן',
    'לא',
    'רוצה',
    'יכול',
    'יכולה',
    'אפשרי',
    'היי',
    'שלום',
    'אז',
    'כי',
    'כל',
    'מי',
    'הוא',
    'היא',
    'אותו',
    'אליו',
    'בבקשה',
    'תודה',
  ].map((w) => skeleton(w)),
);
function skeleton(word: string): string {
  let w = [...word].map((c) => FINALS[c] ?? c).join('');
  for (let i = 0; i < 3 && w.length > 3 && PREFIX.has(w[0]!); i++)
    w = w.slice(1);
  if (w.length > 3 && /[הת]$/u.test(w)) w = w.slice(0, -1);
  return w[0] + w.slice(1).replace(/[יוא]/gu, '');
}

function words(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0591-\u05C7]/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1)
    .map(skeleton)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

function trigrams(w: string): Set<string> {
  const p = `^${w}$`;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  return out;
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;
  // A noun and its verb root: "תשלומ" holds "שלמ".
  if (a.includes(b) || b.includes(a)) return 0.7;
  const [x, y] = [trigrams(a), trigrams(b)];
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  const dice = (2 * shared) / (x.size + y.size);
  return dice >= 0.6 ? dice : 0;
}

export interface FaqScore {
  index: number;
  score: number;
}

/** Every entry's score for what the customer asked, best first. The score is the share of the question's words (rarer words weigh more) the entry holds. */
export function scoreFaq(
  asked: string,
  entries: readonly FaqEntry[],
): FaqScore[] {
  const query = [...new Set(words(asked))];
  if (!query.length || !entries.length)
    return entries.map((_, index) => ({ index, score: 0 }));
  const docs = entries.map((e) => ({
    question: new Set(words(e.question)),
    answer: new Set(words(e.answer)),
  }));
  const weight = (w: string) => {
    const df = docs.filter((d) => d.question.has(w) || d.answer.has(w)).length;
    return Math.log(1 + entries.length / (1 + df));
  };
  const total = query.reduce((sum, w) => sum + weight(w), 0);
  return docs
    .map((d, index) => {
      let got = 0;
      for (const w of query) {
        let best = 0;
        for (const q of d.question) best = Math.max(best, similarity(w, q));
        for (const a of d.answer) best = Math.max(best, similarity(w, a) * 0.6);
        got += weight(w) * best;
      }
      return { index, score: total ? got / total : 0 };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * The entries (1-based, as the interpreter numbers them) that may answer: those the interpreter named and the
 * retrieval confirms, and the best entry when the interpreter named none but it covers the question for sure.
 */
export function groundedFaq(
  named: readonly number[],
  asked: string | readonly string[],
  entries: readonly FaqEntry[],
  opts: { questionIntent: boolean },
): number[] {
  if (!entries.length) return [];
  // The customer's own words and the interpreter's short form of the question: the better cover counts.
  const scores = [...entries.keys()]
    .map((index) => ({
      index,
      score: Math.max(
        ...[asked]
          .flat()
          .map(
            (a) =>
              scoreFaq(a, entries).find((s) => s.index === index)?.score ?? 0,
          ),
      ),
    }))
    .sort((a, b) => b.score - a.score);
  const scoreOf = (n: number) =>
    scores.find((s) => s.index === n - 1)?.score ?? 0;
  const kept = named.filter(
    (n) => n >= 1 && n <= entries.length && scoreOf(n) >= FAQ_MIN_SCORE,
  );
  if (kept.length || named.length || !opts.questionIntent) return kept;
  const best = scores[0];
  return best && best.score >= FAQ_SURE_SCORE ? [best.index + 1] : [];
}
