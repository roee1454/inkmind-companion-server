/** Where a customer came from, as the bot and the webhook can tell. Stored as free text on the customer. */
export type CustomerSource =
  | 'instagram'
  | 'tiktok'
  | 'facebook'
  | 'google'
  | 'website'
  | 'referral'
  | 'walk-in'
  | 'unknown';

/** What a customer can say about how they found the studio: the interpreter's choices (BC-103). */
export const SAID_SOURCES = ['instagram', 'tiktok', 'facebook', 'google', 'website', 'referral', 'walk-in'] as const;
export type SaidSource = (typeof SAID_SOURCES)[number];

const PLACEHOLDER_SOURCES = ['unknown', 'whatsapp', 'google_form'];

/** No real source yet: only then may the webhook, the bot or the health form fill one in. Staff may always change it. */
export function isPlaceholderSource(source: string | null | undefined): boolean {
  return !source?.trim() || PLACEHOLDER_SOURCES.includes(source);
}

/**
 * BC-103: the first message of a `wa.me` link the studio puts in one place it advertises (a bio, a site, a business
 * profile). `detectSourceFromText` reads the source back from it, so each place gets its own count.
 */
export const SOURCE_LINK_TEXTS = {
  instagram: 'היי, הגעתי מהאינסטגרם',
  tiktok: 'היי, הגעתי מהטיקטוק',
  facebook: 'היי, הגעתי מהפייסבוק',
  google: 'היי, מצאתי אתכם בגוגל',
  website: 'היי, הגעתי מהאתר',
} as const satisfies Partial<Record<CustomerSource, string>>;
export type LinkSource = keyof typeof SOURCE_LINK_TEXTS;
