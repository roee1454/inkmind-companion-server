// X7 (docs/bot-spec/07): the model phrases, it never states facts of its own. Every number in its text
// (a date, an hour, a price, a size) must come from what it was given; otherwise the text is not sent.
// Numbers are compared by value, not as substrings (B-12, B-13): "1,200" is the 1200 of "800-1200", "13:00"
// is the "ב־13" the customer wrote and "3 שעות" is 180 minutes, but "5" is not allowed because "15" is.

const MONEY_WORDS = /₪|ש"ח|ש״ח|שקל|מקדמה של|מחיר של/u;
const MONEY_AFTER = /^\s?(?:₪|ש"ח|ש״ח|שקל|שח\b)/u;
const MONEY_BEFORE = /(?:₪|מחיר של|מקדמה של)\s?$/u;
// "עולה 800", "המקדמה היא 300": a price with no currency sign, unless a unit follows ("מקדמה 24 שעות לפני").
const PRICE_WORD_BEFORE = /(?<!\p{L})[הושבל]{0,2}(?:מחיר|מקדמה|עלות|תשלום|סכום|עולה|יעלה|תעלה|עולים|יעלו)(?: (?:הוא|היא|של|בערך|בסביבות|סביב|עד))?[ :]{1,2}(?:כ[־-]?)?$/u;
const UNIT_AFTER = /^\s?(?:ימים|יום|שבוע|חודש|תשלומים|ס"מ|ס״מ|סמ|אנשים)/u;
// The first number of "800-1200 ₪" or "800 עד 1,200 ₪" is a price too.
const MONEY_RANGE_AFTER = /^\s?(?:[-–־]|עד)\s?\d[\d,]*\s?(?:₪|ש"ח|ש״ח|שקל|שח\b)/u;
const HOUR_BEFORE = /(?:ב[־-]|בשעה\s|משעה\s|עד\s|מ[־-])$/u;
const HOURS_AFTER = /^\s?(?:שעות|שעה)/u;
const MINUTES_AFTER = /^\s?(?:דקות|דק')/u;
const TOKEN = /\d{1,2}:\d{2}|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?!\d)|\d{1,3}(?:,\d{3})+|\d+/gu;

export interface Values {
  nums: Set<number>;
  hours: Set<number>;
  times: Set<string>;
  dates: Set<string>;
  minutes: Set<number>;
  percents: Set<number>;
  money: Set<number>;
}

type Token = { raw: string; kind: 'time' | 'date' | 'money' | 'percent' | 'minutes' | 'hour' | 'num'; key: string | number };

function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const raw = m[0];
    const at = m.index;
    const before = text.slice(Math.max(0, at - 28), at);
    const after = text.slice(at + raw.length, at + raw.length + 6);
    if (raw.includes(':')) {
      const [h, mm] = raw.split(':').map(Number) as [number, number];
      out.push({ raw, kind: 'time', key: `${h}:${String(mm).padStart(2, '0')}` });
      continue;
    }
    const dotted = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/u.exec(raw);
    if (dotted) {
      const [d, mo] = [Number(dotted[1]), Number(dotted[2])];
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) out.push({ raw, kind: 'date', key: `${d}.${mo}` });
      // "10.30" is not a date: an hour written with a dot.
      else if (d <= 23 && mo <= 59) out.push({ raw, kind: 'time', key: `${d}:${String(mo).padStart(2, '0')}` });
      else out.push({ raw, kind: 'num', key: Number(raw.replace(/[./]/gu, '')) });
      continue;
    }
    const n = Number(raw.replace(/,/gu, ''));
    if (after.startsWith('%') || /אחוז/u.test(after)) out.push({ raw, kind: 'percent', key: n });
    else if (MONEY_AFTER.test(after) || MONEY_RANGE_AFTER.test(text.slice(at + raw.length, at + raw.length + 24)) || MONEY_BEFORE.test(before)) out.push({ raw, kind: 'money', key: n });
    else if (HOURS_AFTER.test(after)) out.push({ raw, kind: 'minutes', key: n * 60 });
    else if (MINUTES_AFTER.test(after)) out.push({ raw, kind: 'minutes', key: n });
    else if (PRICE_WORD_BEFORE.test(before) && !UNIT_AFTER.test(after)) out.push({ raw, kind: 'money', key: n });
    else if (HOUR_BEFORE.test(before) && n <= 23) out.push({ raw, kind: 'hour', key: n });
    else out.push({ raw, kind: 'num', key: n });
  }
  return out;
}

/** Every value a text states, in each form it may be said back. */
export function valuesOf(texts: readonly string[], opts: { money: boolean } = { money: true }): Values {
  const v: Values = { nums: new Set(), hours: new Set(), times: new Set(), dates: new Set(), minutes: new Set(), percents: new Set(), money: new Set() };
  for (const text of texts)
    for (const t of tokens(text)) {
      if (t.kind === 'time') {
        v.times.add(t.key as string);
        const [h, mm] = (t.key as string).split(':').map(Number) as [number, number];
        if (mm === 0) v.hours.add(h);
        v.nums.add(h);
      } else if (t.kind === 'date') {
        v.dates.add(t.key as string);
        const [d, mo] = (t.key as string).split('.').map(Number) as [number, number];
        v.nums.add(d).add(mo);
        const year = /[./](\d{4})$/u.exec(t.raw)?.[1];
        if (year) v.nums.add(Number(year));
      } else if (t.kind === 'hour') {
        v.hours.add(t.key as number);
        v.times.add(`${t.key as number}:00`);
        v.nums.add(t.key as number);
      } else if (t.kind === 'minutes') {
        v.minutes.add(t.key as number);
      } else if (t.kind === 'percent') {
        if (opts.money) v.percents.add(t.key as number);
      } else if (t.kind === 'money') {
        // BC-089: only a number the facts state as an amount (₪, a price or deposit word, a range) licenses an amount.
        if (opts.money) {
          v.money.add(t.key as number);
          v.nums.add(t.key as number);
        }
      } else {
        const n = t.key as number;
        v.nums.add(n);
        // A bare number in the facts may be a duration in minutes ("משך: 180") or a price ("800-1200 ₪" splits).
        v.minutes.add(n);
        if (n <= 23) v.hours.add(n);
      }
    }
  return v;
}

function merge(a: Values, b: Values): Values {
  const m = <T>(x: Set<T>, y: Set<T>) => new Set([...x, ...y]);
  return {
    nums: m(a.nums, b.nums),
    hours: m(a.hours, b.hours),
    times: m(a.times, b.times),
    dates: m(a.dates, b.dates),
    minutes: m(a.minutes, b.minutes),
    percents: m(a.percents, b.percents),
    money: m(a.money, b.money),
  };
}

function allowed(t: Token, v: Values): boolean {
  switch (t.kind) {
    case 'time': {
      const [h, mm] = (t.key as string).split(':').map(Number) as [number, number];
      return v.times.has(t.key as string) || (mm === 0 && v.hours.has(h));
    }
    case 'date':
      return v.dates.has(t.key as string);
    case 'hour':
      return v.hours.has(t.key as number) || v.times.has(`${t.key as number}:00`);
    case 'minutes':
      return v.minutes.has(t.key as number);
    case 'percent':
      return v.percents.has(t.key as number);
    case 'money':
      return v.money.has(t.key as number);
    case 'num': {
      const n = t.key as number;
      return v.nums.has(n) || v.minutes.has(n) || v.minutes.has(n * 60) || (n <= 23 && v.hours.has(n));
    }
  }
}

export type GuardVerdict = { ok: true } | { ok: false; reason: 'number' | 'money' | 'cancelled' | 'slot'; found: string };

/**
 * `facts` are what the studio gave (the goals' facts, the fixed texts, the bot's earlier messages);
 * `said` is what the customer or staff wrote in the chat, which may be said back as a date, an hour or a size, never as a price or a percent.
 * BC-089: an amount is allowed only when a fact states it as an amount (the artist's estimate, the deposit); a bare
 * number in the facts (a size, a duration) never licenses one.
 */
export function guardPhrasing(text: string, facts: readonly string[], said: readonly string[] = []): GuardVerdict {
  const values = merge(valuesOf(facts), valuesOf(said, { money: false }));
  for (const t of tokens(text)) if (!allowed(t, values)) return { ok: false, reason: t.kind === 'money' || t.kind === 'percent' ? 'money' : 'number', found: t.raw };
  const money = text.match(MONEY_WORDS);
  if (money && !MONEY_WORDS.test(facts.join('\n'))) return { ok: false, reason: 'money', found: money[0] };
  return { ok: true };
}

const CANCELLED_CLAIMS = [
  /(?<!\p{L})(?:ביטלתי|בוטל(?:ה|ו)?)(?!\p{L})[^.!?\n]{0,20}(?<!\p{L})(?:ה|ל|ב)?(?:תור(?:ים)?|פגיש(?:ה|ת)|סשן)(?!\p{L})/u,
  /(?<!\p{L})(?:ה|ש?ה)?(?:תור(?:ים)?|פגיש(?:ה|ת)|סשן)(?!\p{L})[^.!?\n]{0,40}(?<!\p{L})(?:בוטל(?:ה|ו)?|מבוטל(?:ת|ים)?)(?!\p{L})/u,
  // "הייעוץ" and "הקעקוע" only as the thing cancelled itself: "ביטלתי את הבקשה לייעוץ" closes a request.
  /(?<!\p{L})ביטלתי(?: ל\p{L}+)? את ה(?:ייעוץ|קעקוע)(?!\p{L})/u,
  /(?<!\p{L})ה(?:ייעוץ|קעקוע)(?!\p{L})[^.!?\n]{0,40}(?<!\p{L})(?:בוטל(?:ה|ו)?|מבוטל(?:ת|ים)?)(?!\p{L})/u,
  // The short way of saying it, with nothing named: "סבבה, ביטלתי".
  /(?<!\p{L})ביטלתי(?: ל\p{L}+)?(?=\s*(?:[,.!?\n]|$))/u,
  /(?:^|\n)(?:(?:סבבה|סגור|טוב|בסדר|אוקיי),? )?בוטל(?=\s*(?:[,.!?\n]|$))/u,
];

/** Words that tell the customer an appointment was cancelled, or null. "לא ביטלתי" and "אם התור יבוטל" are not such a claim. */
export function claimsCancelled(text: string): string | null {
  for (const re of CANCELLED_CLAIMS) {
    const m = re.exec(text);
    if (m && !/(?<!\p{L})(?:לא|אם|עוד לא)(?!\p{L})/u.test(`${text.slice(Math.max(0, m.index - 6), m.index)}${m[0]}`)) return m[0];
  }
  return null;
}

/** What goes out instead of a blocked text; the conversation is marked for staff (X7). */
export const GUARD_FALLBACK = 'רגע, אני מעביר את זה למישהו מהסטודיו שיחזור אליך פה 🖤';

// The studio's look (Roee, 2026-12-14): customer texts use only ✨, 🖤 and 📍 (📍 next to the address).
const STUDIO_EMOJI = new Set(['✨', '🖤', '📍']);
const PICTOGRAPH = /\p{Extended_Pictographic}\uFE0F?(?:\p{Emoji_Modifier})?/gu;

/** Takes out every emoji `keep` refuses. One that stood between two sentences leaves a comma, so they don't run together. */
function dropEmoji(text: string, keep: (emoji: string, at: number) => boolean): string {
  return text
    .replace(PICTOGRAPH, (e, at: number) => (keep(e.replace('\uFE0F', ''), at) ? e : '\uE001'))
    .replace(/(?<=[\p{L}\d]) ?(?:\uE001 ?)+(?=\p{L})/gu, ', ')
    .replace(/\uE001/gu, '');
}

/** The model's text with any other emoji taken out. */
export function keepStudioEmoji(text: string): string {
  return dropEmoji(text, (e) => STUDIO_EMOJI.has(e))
    .replace(/ {2,}/g, ' ')
    .replace(/ +$/gm, '')
    .trim();
}

const W = (word: string) => new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'gu');

const ofMyself = (word: string) => new RegExp(`(?<!\\p{L})(אני (?:גם |רק |כבר )?)${word}(?!\\p{L})`, 'gu');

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
  // Only what the bot says about itself: "כשאת בודקת" is the customer.
  [ofMyself('בודקת'), '$1בודק'],
  [ofMyself('מוודאת'), '$1מוודא'],
  [ofMyself('שמחה'), '$1שמח'],
  // "מאשר/ת": the form that tells the customer a bot wrote it; the plain word reads as a person's.
  [/(\p{Script=Hebrew}+)\/(?:ת|י|ה|ית|מת|תי)(?!\p{L})/gu, '$1'],
];

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/**
 * The lines of a reply that are Hebrew. A small model sometimes writes its notes on the instructions ("This is not
 * the first reply...") before the message; a customer must never see them.
 */
export function hebrewOnly(text: string): string {
  // B-90: English the customer wants tattooed ("Carpe Diem") is quoted back; quoted text is never a note of the model.
  const quoted: string[] = [];
  const kept = text.replace(/["“”״]([^"“”״\n]{1,80})["“”״]/gu, (m) => `\uE000${quoted.push(m) - 1}\uE000`);
  const out = kept
    // A note of the model in English inside a Hebrew line (live test S1-1: "...none. Good.הסטודיו"): three Latin words or more.
    .replace(/(?:https?:\/\/\S+)|(?:[\p{Script=Latin}][\p{Script=Latin}'’-]*[\s,.;:!?]+){2,}[\p{Script=Latin}][\p{Script=Latin}'’-]*[.,;:!?]*/gu, (m) => (m.startsWith('http') ? m : ''))
    .split('\n')
    .filter((line) => count(line.replace(/https?:\/\/\S+/gu, ''), /\p{Script=Latin}/gu) <= count(line, /\p{Script=Hebrew}/gu) || line.includes('\uE000'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out.replace(/\uE000(\d+)\uE000/gu, (_m, i: string) => quoted[Number(i)]!);
}

/**
 * One message of the model in the studio's look: its words fixed and light punctuation (one "!" at most, no "...",
 * dashes or semicolons, and no full stop at the end, as people write on WhatsApp).
 */
export function tidyPhrasing(text: string): string {
  let out = keepStudioEmoji(hebrewOnly(text));
  for (const [from, to] of WORD_FIXES) out = out.replace(from, to);
  let bangs = 0;
  out = out
    .replace(/!+/gu, () => (bangs++ === 0 ? '!' : '.'))
    .replace(/\?{2,}/gu, '?')
    .replace(/\s*(?:\.{2,}|…)\s*(?=[^\s.…])/gu, ', ')
    .replace(/\s*(?:\.{2,}|…)\s*$/u, '')
    .replace(/\s+[—–]\s+/gu, ', ')
    .replace(/;/gu, ',')
    .replace(/,\s*(\p{Extended_Pictographic})/gu, ' $1')
    .replace(/(?<![.\d])\.(?=\s*(?:\p{Extended_Pictographic}\uFE0F?\s*)?$)/u, '');
  return out.replace(/ {2,}/g, ' ').replace(/ +$/gm, '').trim();
}

/**
 * The reply's messages, tidied, the empty ones dropped and those past `most` joined into the last one. Of the
 * emoji only a 🖤 that closes the whole reply stays.
 */
export function tidyMessages(messages: readonly string[], most: number): string[] {
  const tidy = messages.map(tidyPhrasing).filter(Boolean);
  const kept = tidy.length > most ? [...tidy.slice(0, most - 1), tidy.slice(most - 1).join('\n')] : tidy;
  return kept
    .map((m, i) =>
      dropEmoji(m, (e, at) => e === '🖤' && i === kept.length - 1 && at >= m.trimEnd().length - '🖤'.length)
        .replace(/ {2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}
