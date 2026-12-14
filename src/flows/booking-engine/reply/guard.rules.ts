// X7 (docs/bot-spec/07): the model phrases, it never states facts of its own. Every number in its text
// (a date, an hour, a price, a size) must come from the facts it was given; otherwise the text is not sent.

const NUMBER = /\d+(?:[.:/,]\d+)*/gu;
const MONEY_WORDS = /₪|ש"ח|ש״ח|שקל|מקדמה של|מחיר של/u;

export type GuardVerdict = { ok: true } | { ok: false; reason: 'number' | 'money'; found: string };

export function guardPhrasing(text: string, facts: readonly string[]): GuardVerdict {
  const allowed = facts.join('\n');
  for (const n of text.match(NUMBER) ?? []) if (!allowed.includes(n)) return { ok: false, reason: 'number', found: n };
  const money = text.match(MONEY_WORDS);
  if (money && !MONEY_WORDS.test(allowed)) return { ok: false, reason: 'money', found: money[0] };
  return { ok: true };
}

/** What goes out instead of a blocked text; the conversation is marked for staff (X7). */
export const GUARD_FALLBACK = 'רגע, אני מעביר את זה למישהו מהסטודיו שיחזור אליך פה 🖤';

// The studio's look (Roee, 2026-12-14): customer texts use only ✨, 🖤 and 📍 (📍 next to the address).
const STUDIO_EMOJI = new Set(['✨', '🖤', '📍']);
const PICTOGRAPH = /\p{Extended_Pictographic}\uFE0F?(?:\p{Emoji_Modifier})?/gu;

/** The model's text with any other emoji taken out. */
export function keepStudioEmoji(text: string): string {
  return text
    .replace(PICTOGRAPH, (e) => (STUDIO_EMOJI.has(e.replace('\uFE0F', '')) ? e : ''))
    .replace(/ {2,}/g, ' ')
    .replace(/ +$/gm, '')
    .trim();
}

const W = (word: string) => new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'gu');

/**
 * Words a small model makes up or gets wrong, and slips out of the bot's one voice (Roee, 2026-12-14: one man,
 * first person singular; the studio is "הסטודיו", never "אנחנו"). The prompt asks for this; these catch what it misses.
 */
const WORD_FIXES: readonly [RegExp, string][] = [
  [W('הקעקועאים'), 'המקעקעים'],
  [W('קעקועאים'), 'מקעקעים'],
  [W('הקעקועאי(?:ת)?'), 'המקעקע'],
  [W('קעקועאי(?:ת)?'), 'מקעקע'],
  [W('אנחנו עובדים'), 'הסטודיו עובד'],
  [W('אנחנו פתוחים'), 'הסטודיו פתוח'],
  [W('ונחזור'), 'ואחזור'],
  [W('נחזור'), 'אחזור'],
  [W('ונעדכן'), 'ואעדכן'],
  [W('נעדכן'), 'אעדכן'],
  [W('נבדוק'), 'אבדוק'],
  [W('נשמח'), 'אשמח'],
  [W('בודקת'), 'בודק'],
  [W('מוודאת'), 'מוודא'],
  [W('שמחה'), 'שמח'],
  // "מאשר/ת": the form that tells the customer a bot wrote it; the plain word reads as a person's.
  [/(\p{Script=Hebrew}+)\/(?:ת|י|ה|ית|מת|תי)(?!\p{L})/gu, '$1'],
];

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/**
 * The lines of a reply that are Hebrew. A small model sometimes writes its notes on the instructions ("This is not
 * the first reply...") before the message; a customer must never see them.
 */
export function hebrewOnly(text: string): string {
  return text
    // A note of the model in English inside a Hebrew line (live test S1-1: "...none. Good.הסטודיו"): three Latin words or more.
    .replace(/(?:https?:\/\/\S+)|(?:[\p{Script=Latin}][\p{Script=Latin}'’-]*[\s,.;:!?]+){2,}[\p{Script=Latin}][\p{Script=Latin}'’-]*[.,;:!?]*/gu, (m) => (m.startsWith('http') ? m : ''))
    .split('\n')
    .filter((line) => count(line.replace(/https?:\/\/\S+/gu, ''), /\p{Script=Latin}/gu) <= count(line, /\p{Script=Hebrew}/gu))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The model's text in the studio's look: its words fixed, no emoji but one after the greeting of the first
 * reply, and light punctuation (one "!" at most, no "...", dashes or semicolons).
 */
export function tidyPhrasing(text: string, firstReply: boolean): string {
  let out = keepStudioEmoji(hebrewOnly(text));
  let kept = 0;
  out = out.replace(PICTOGRAPH, (e) => (firstReply && kept++ === 0 ? e : ''));
  for (const [from, to] of WORD_FIXES) out = out.replace(from, to);
  let bangs = 0;
  out = out
    .replace(/!+/gu, () => (bangs++ === 0 ? '!' : '.'))
    .replace(/\?{2,}/gu, '?')
    .replace(/\s*(?:\.{2,}|…)\s*(?=[^\s.…])/gu, ', ')
    .replace(/\s*(?:\.{2,}|…)\s*$/u, '.')
    .replace(/\s+[—–]\s+/gu, ', ')
    .replace(/;/gu, ',')
    .replace(/,\s*(\p{Extended_Pictographic})/gu, ' $1');
  return out.replace(/ {2,}/g, ' ').replace(/ +$/gm, '').trim();
}
