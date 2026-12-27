import type { FaqLocation } from '../../../../domain/faq/faq.dto.js';
import type { BotQuestion } from '../../../../domain/conversations/bot-question/bot-question.rules.js';
import { renderOptions } from '../text.rules.js';

// What goes out after the text of a reply as a WhatsApp message of its own kind: a location pin (BC-178) and the
// artists to swipe through (BC-179).

export interface ArtistCard {
  name: string;
  /** A public link to a JPEG or PNG: Meta downloads it. */
  picture: string;
  portfolio: string;
}

export type RichMessage =
  | { kind: 'location'; location: FaqLocation }
  /** `instead` is the list with the links, for when WhatsApp refuses the cards. */
  | { kind: 'artists'; cards: ArtistCard[]; instead: string };

/** WhatsApp takes 2 to 10 cards. */
export const FEWEST_CARDS = 2;
export const MOST_CARDS = 10;
export const CARDS_TEXT = 'אפשר להחליק ולראות עבודות של כל מקעקע:';
/** At most 20 characters. */
export const CARD_BUTTON = 'לעבודות';

const LINK = /:\s+https?:\S+$/u;

/** The question as the text says it when the cards carry the links. */
export function withoutLinks(question: BotQuestion): BotQuestion {
  return { ...question, options: question.options.map((o) => ({ ...o, label: o.label.replace(LINK, '') })) };
}

export function artistsMessage(cards: ArtistCard[], question: BotQuestion): RichMessage {
  return { kind: 'artists', cards, instead: renderOptions(question) ?? '' };
}

/** What staff read in the conversation in place of the cards. */
export const cardsAsText = (cards: readonly ArtistCard[]): string => [CARDS_TEXT, ...cards.map((c) => `${c.name}: ${c.portfolio}`)].join('\n');

/** Google serves an account's picture small unless asked for a size. */
export const largePicture = (url: string): string => url.replace(/=s\d+(-c)?$/u, '=s640-c');
