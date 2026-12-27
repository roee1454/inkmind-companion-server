import { z } from 'zod';
import { readSlotWords, slotWordsLabel } from '../slots/slot.rules.js';
import {
  escapeText,
  NOT_UNDERSTOOD,
  sentAt,
  type ChatLine,
  type Interpretation,
} from './interpretation.rules.js';

// BC-084: while staff answered the customer, nothing they settled reached the machines, so the bot came back
// asking for what was already said ("which day?" after "Tuesday at two", "just checking" after "sounds great").
// When staff wrote since the bot's last turn, a second reading goes over that part of the conversation. The model
// only proposes facts, each with the words it took them from; code keeps a fact only when those words are really
// there, and the slot is still checked against the calendar like any other.

const quoted = <T extends z.ZodTypeAny>(value: T) =>
  z.object({ value, quote: z.string().min(1).max(200) });

export const catchUpSchema = z.object({
  /** BC-180: what is going to be booked, when staff said it or the customer asked for it or agreed to it. */
  kind: quoted(z.enum(['consultation', 'session'])).nullable(),
  /** BC-180: the artist it is with, by name; for a staff member's "אצלי", the name of the one who wrote it. */
  artist: quoted(z.string().min(1).max(60)).nullable(),
  description: quoted(z.string().min(1).max(200)).nullable(),
  placement: quoted(z.string().min(1).max(60)).nullable(),
  size: quoted(
    z.union([z.number().positive(), z.string().min(1).max(60)]),
  ).nullable(),
  /** The day and hour the lines settled, in the form of `slotText` ("2026-12-29 14:00"). */
  slot: z
    .object({
      text: z.string().min(1).max(80),
      /** Where the day and the hour were said, each copied from one line. */
      quotes: z.array(z.string().min(1).max(200)).min(1).max(3),
      /** The customer's yes to a concrete day and hour staff offered, copied from their line; else null. */
      agreedQuote: z.string().min(1).max(200).nullable(),
    })
    .nullable(),
});
export type CatchUpOutput = z.infer<typeof catchUpSchema>;

export const NOTHING_CAUGHT: CatchUpOutput = {
  kind: null,
  artist: null,
  description: null,
  placement: null,
  size: null,
  slot: null,
};

/** What survived the check: facts for the open request, and whether the customer agreed to a time staff offered. */
export interface CaughtUp {
  kind: 'consultation' | 'session' | null;
  artist: string | null;
  description: string | null;
  placement: string | null;
  size: number | string | null;
  slotText: string | null;
  /** Staff offered this exact day and hour and the customer said yes: the slot is checked and taken without "just checking". */
  agreed: boolean;
}

/** Comparable text: no punctuation, emoji or Hebrew maqaf, single spaces. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** The index of the first line the quote is taken from (of `from`, when given), or -1. */
function lineOf(
  lines: readonly ChatLine[],
  quote: string,
  from?: ChatLine['from'],
): number {
  const q = plain(quote);
  if (!q) return -1;
  return lines.findIndex(
    (l) => (!from || l.from === from) && plain(l.text).includes(q),
  );
}

/**
 * Keeps only what the conversation really says. A detail must be quoted from the customer's own words. The kind and the
 * artist may be staff's word too, never the bot's; the artist is named in the quoted line or is who wrote it. A slot must be
 * quoted from the lines, and its words must not contradict them. "Agreed" needs a concrete start, an offer quoted from
 * a staff line, and the customer's yes quoted from a later customer line.
 */
export function checkCatchUp(
  raw: CatchUpOutput,
  lines: readonly ChatLine[],
): CaughtUp {
  const fromCustomer = <T>(
    fact: { value: T; quote: string } | null,
  ): T | null =>
    fact && lineOf(lines, fact.quote, 'customer') >= 0 ? fact.value : null;
  const settled = <T>(
    fact: { value: T; quote: string } | null,
  ): { value: T; line: ChatLine } | null => {
    // The latest line that says it: the bot may have asked the same words before.
    const q = fact && plain(fact.quote);
    const line = q
      ? lines.findLast((l) => l.from !== 'bot' && plain(l.text).includes(q))
      : undefined;
    return fact && line ? { value: fact.value, line } : null;
  };
  const artist = settled(raw.artist);
  const slot = raw.slot;
  const quotesFound = slot ? slot.quotes.map((q) => lineOf(lines, q)) : [];
  const text = slot && quotesFound.every((i) => i >= 0) ? slot.text.trim() : null;
  const words = text ? readSlotWords(text) : null;
  const slotText = words && words.kind !== 'unknown' ? text : null;
  let agreed = false;
  if (slot && slotText && slot.agreedQuote && words?.kind === 'exact') {
    const offer = Math.min(
      ...slot.quotes
        .map((q) => lineOf(lines, q, 'staff'))
        .filter((i) => i >= 0),
    );
    const yes = lines.findLastIndex(
      (l) =>
        l.from === 'customer' &&
        plain(l.text).includes(plain(slot.agreedQuote!)),
    );
    agreed = Number.isFinite(offer) && yes > offer;
  }
  return {
    kind: settled(raw.kind)?.value ?? null,
    artist:
      artist &&
      (plain(artist.line.text).includes(plain(artist.value)) ||
        artist.line.staffName === artist.value)
        ? artist.value
        : null,
    description: fromCustomer(raw.description),
    placement: fromCustomer(raw.placement),
    size: fromCustomer(raw.size),
    slotText,
    agreed,
  };
}

/** Whether the turn's time is the one the customer agreed to when staff offered it (the same start, however written). */
export function agreedTo(c: CaughtUp | null, slotText: string | null | undefined): boolean {
  if (!c?.agreed || !c.slotText || !slotText) return false;
  const [a, b] = [readSlotWords(c.slotText), readSlotWords(slotText)];
  return a.kind === 'exact' && b.kind === 'exact' && a.start.getTime() === b.start.getTime();
}

export function caughtAnything(c: CaughtUp): boolean {
  return Boolean(
    c.kind ||
    c.artist ||
    c.description ||
    c.placement ||
    c.size !== null ||
    c.slotText,
  );
}

/** Intents that say nothing of their own once staff settled what is booked: "סבבה" to "אקבע לך ייעוץ" goes on to book it. */
const FOLLOWS_STAFF = new Set<Interpretation['intent']>(['confirm', 'other']);

/**
 * The turn's reading with what the catch-up found: a field the new message left empty is filled. A time from the
 * catch-up replaces the message's own words only when those name no exact time and the catch-up's do ("בשתיים"
 * answering "שלישי, באיזו שעה?"). `nothingOpen`: with no request and no appointment, the kind and the artist staff
 * settled start the booking (BC-180).
 */
export function withCatchUp(
  reading: Interpretation,
  c: CaughtUp,
  nothingOpen = false,
): Interpretation {
  const own = reading.slotText ? readSlotWords(reading.slotText) : null;
  const theirs = c.slotText ? readSlotWords(c.slotText) : null;
  const slotText =
    !reading.slotText || (own?.kind !== 'exact' && theirs?.kind === 'exact')
      ? (c.slotText ?? reading.slotText)
      : reading.slotText;
  return {
    ...reading,
    ...(nothingOpen
      ? {
          intent:
            c.kind && FOLLOWS_STAFF.has(reading.intent)
              ? ('book' as const)
              : reading.intent,
          kind: reading.kind ?? c.kind,
          artist: reading.artist ?? c.artist,
        }
      : {}),
    description: reading.description ?? c.description,
    placement: reading.placement ?? c.placement,
    size: reading.size ?? c.size,
    slotText,
  };
}

/** BC-180: the reading of a conversation given back with no new message: only what the stretch staff held settled. */
export function pickUpReading(c: CaughtUp): Interpretation {
  return withCatchUp(
    { ...NOT_UNDERSTOOD, intent: 'book', confidence: 'high' },
    c,
    true,
  );
}

const KIND = { consultation: 'פגישת ייעוץ', session: 'קעקוע' } as const;

/** What staff are told the bot took from the conversation, in one line. */
export function caughtSummary(c: CaughtUp): string {
  return [
    ...(c.kind ? [`לקבוע: ${KIND[c.kind]}`] : []),
    ...(c.artist ? [`אצל: ${c.artist}`] : []),
    ...(c.description ? [`הקעקוע: ${c.description}`] : []),
    ...(c.placement ? [`מיקום: ${c.placement}`] : []),
    ...(c.size !== null
      ? [`גודל: ${typeof c.size === 'number' ? `${c.size} ס"מ` : c.size}`]
      : []),
    ...(c.slotText
      ? [
          `מועד: ${slotWordsLabel(c.slotText)}${c.agreed ? ' (הלקוח הסכים למועד שהצוות הציע)' : ''}`,
        ]
      : []),
  ].join(' · ');
}

const WHO: Record<ChatLine['from'], string> = {
  customer: 'לקוח',
  bot: 'בוט',
  staff: 'צוות',
};

/** The catch-up model's input: the open request, then the lines since the bot's last turn, numbered. */
export function buildCatchUpInput(
  lines: readonly ChatLine[],
  request: readonly string[],
  now: string,
  calendar: readonly string[],
): string {
  return [
    `<now>\n${now}\n</now>`,
    `<calendar>\n${calendar.join('\n')}\n</calendar>`,
    request.length
      ? `<request>\n${request.map(escapeText).join('\n')}\n</request>`
      : '',
    `<conversation>\n${lines.map((l, i) => `${i + 1}. ${sentAt(l.at)}${WHO[l.from]}${l.staffName ? ` (${escapeText(l.staffName)})` : ''}: ${escapeText(l.text.slice(0, 400))}`).join('\n')}\n</conversation>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
