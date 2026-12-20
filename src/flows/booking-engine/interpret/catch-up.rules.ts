import { z } from 'zod';
import { readSlotWords } from '../slots/slot.rules.js';
import {
  escapeText,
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
  description: quoted(z.string().min(1).max(200)).nullable(),
  placement: quoted(z.string().min(1).max(60)).nullable(),
  size: quoted(
    z.union([z.number().positive(), z.string().min(1).max(60)]),
  ).nullable(),
  /** The day and hour, in Hebrew words joined from the lines that said them ("שלישי הקרוב בשתיים"). */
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
  description: null,
  placement: null,
  size: null,
  slot: null,
};

/** What survived the check: facts for the open request, and whether the customer agreed to a time staff offered. */
export interface CaughtUp {
  description: string | null;
  placement: string | null;
  size: number | string | null;
  slotText: string | null;
  /** Staff offered this exact day and hour and the customer said yes: the slot is checked and taken without "just checking". */
  agreed: boolean;
}

/** Comparable text: no punctuation, emoji or Hebrew maqaf, single spaces. */
function plain(text: string): string {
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
 * Keeps only what the conversation really says. A detail must be quoted from the customer's own words. A slot must be
 * quoted from the lines, and its words must not contradict them. "Agreed" needs a concrete start, an offer quoted from
 * a staff line, and the customer's yes quoted from a later customer line.
 */
export function checkCatchUp(
  raw: CatchUpOutput,
  lines: readonly ChatLine[],
  now: Date,
): CaughtUp {
  const fromCustomer = <T>(
    fact: { value: T; quote: string } | null,
  ): T | null =>
    fact && lineOf(lines, fact.quote, 'customer') >= 0 ? fact.value : null;
  const slot = raw.slot;
  const quotesFound = slot ? slot.quotes.map((q) => lineOf(lines, q)) : [];
  let slotText: string | null =
    slot && quotesFound.every((i) => i >= 0) ? slot.text.trim() : null;
  const words = slotText ? readSlotWords(slotText, now) : null;
  // The joined words and the quotes they came from must name the same time when both name one.
  const fromQuotes =
    slot && slotText ? readSlotWords(slot.quotes.join(' '), now) : null;
  if (
    words?.kind === 'exact' &&
    fromQuotes?.kind === 'exact' &&
    words.start.getTime() !== fromQuotes.start.getTime()
  )
    slotText = null;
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
    description: fromCustomer(raw.description),
    placement: fromCustomer(raw.placement),
    size: fromCustomer(raw.size),
    slotText,
    agreed,
  };
}

/** Whether the turn's time is the one the customer agreed to when staff offered it (the same start, however written). */
export function agreedTo(
  c: CaughtUp | null,
  slotText: string | null | undefined,
  now: Date,
): boolean {
  if (!c?.agreed || !c.slotText || !slotText) return false;
  const [a, b] = [readSlotWords(c.slotText, now), readSlotWords(slotText, now)];
  return (
    a.kind === 'exact' &&
    b.kind === 'exact' &&
    a.start.getTime() === b.start.getTime()
  );
}

export function caughtAnything(c: CaughtUp): boolean {
  return Boolean(c.description || c.placement || c.size !== null || c.slotText);
}

/**
 * The turn's reading with what the catch-up found: a field the new message left empty is filled. A time from the
 * catch-up replaces the message's own words only when those name no exact time and the catch-up's do ("בשתיים"
 * answering "שלישי, באיזו שעה?").
 */
export function withCatchUp(
  reading: Interpretation,
  c: CaughtUp,
  now: Date,
): Interpretation {
  const own = reading.slotText ? readSlotWords(reading.slotText, now) : null;
  const theirs = c.slotText ? readSlotWords(c.slotText, now) : null;
  const slotText =
    !reading.slotText || (own?.kind !== 'exact' && theirs?.kind === 'exact')
      ? (c.slotText ?? reading.slotText)
      : reading.slotText;
  return {
    ...reading,
    description: reading.description ?? c.description,
    placement: reading.placement ?? c.placement,
    size: reading.size ?? c.size,
    slotText,
  };
}

/** What staff are told the bot took from the conversation, in one line. */
export function caughtSummary(c: CaughtUp): string {
  return [
    ...(c.description ? [`הקעקוע: ${c.description}`] : []),
    ...(c.placement ? [`מיקום: ${c.placement}`] : []),
    ...(c.size !== null
      ? [`גודל: ${typeof c.size === 'number' ? `${c.size} ס"מ` : c.size}`]
      : []),
    ...(c.slotText
      ? [
          `מועד: ${c.slotText}${c.agreed ? ' (הלקוח הסכים למועד שהצוות הציע)' : ''}`,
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
): string {
  return [
    `<now>\n${now}\n</now>`,
    request.length
      ? `<request>\n${request.map(escapeText).join('\n')}\n</request>`
      : '',
    `<conversation>\n${lines.map((l, i) => `${i + 1}. ${WHO[l.from]}: ${escapeText(l.text.slice(0, 400))}`).join('\n')}\n</conversation>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
