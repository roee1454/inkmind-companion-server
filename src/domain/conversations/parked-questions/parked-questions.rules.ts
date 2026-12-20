import type { ParkedQuestionTopic } from '../../../generated/prisma/enums.js';

// BC-087: what the bot does with a question it could not answer, and how one question is told apart from another.

/** What the phraser may mark: the stored topics, and three it marks only so the code acts on them (never stored). */
export const PHRASER_TOPICS = ['parking', 'what_to_bring', 'location_access', 'studio_policy', 'aftercare', 'artist', 'other', 'price', 'health', 'private_data'] as const;
export type PhraserTopic = (typeof PHRASER_TOPICS)[number];

/**
 * `park`: staff get the question and the bot carries on. `handoff`: a medical question goes to a person whatever
 * else is open. `drop`: nothing is parked; private data is refused by the phraser, and price is always answered
 * from the facts, never parked (Roee, 2026-12-20: the artist gives his estimate, a price range, per tattoo).
 */
export type ParkVerdict = { do: 'park'; topic: ParkedQuestionTopic } | { do: 'handoff' } | { do: 'drop' };

export function parkVerdict(topic: PhraserTopic): ParkVerdict {
  if (topic === 'health') return { do: 'handoff' };
  if (topic === 'private_data' || topic === 'price') return { do: 'drop' };
  return { do: 'park', topic };
}

const KEY_LENGTH = 60;

/**
 * The dedupe key: the topic, or for `other` the question's words without punctuation, doubled spaces and the
 * Hebrew prefixes ה and ו at the start of a word, so "והחניה?" and "החניה" are one question.
 */
export function topicKeyOf(topic: ParkedQuestionTopic, question: string): string {
  if (topic !== 'other') return topic;
  const words = question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean)
    .map((w) => (w.length > 2 ? w.replace(/^ו?ה?/u, '') : w))
    .join(' ');
  return `other:${words.slice(0, KEY_LENGTH)}`;
}

/** Staff hear that the customer asked again at most once an hour, so a pressing customer is no spam. */
const ASKED_AGAIN_NOTICE_MS = 3_600_000;

export function askedAgainNotice(lastNoticeAt: Date, now: Date): boolean {
  return now.getTime() - lastNoticeAt.getTime() >= ASKED_AGAIN_NOTICE_MS;
}

/** The customer's words as kept with the question. */
export function customerWordsOf(text: string | null | undefined): string | null {
  const t = text?.trim();
  return t ? t.slice(0, 300) : null;
}
