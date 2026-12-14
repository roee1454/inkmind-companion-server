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
export const GUARD_FALLBACK = 'אני בודק את זה מול הצוות ונחזור אליך בהקדם 🖤';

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
