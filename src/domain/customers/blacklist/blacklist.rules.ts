// BC-102: the studio's blacklist. A customer on it did something the studio remembers (did not show up, cursed, was
// unpleasant). They are still answered and booked; the mark is a warning staff see wherever the customer shows.

export const BLACKLIST_REASONS = ['no_show', 'abusive', 'unpleasant', 'other'] as const;
export type BlacklistReasonCode = (typeof BLACKLIST_REASONS)[number];

export const BLACKLIST_REASON_LABEL: Record<BlacklistReasonCode, string> = {
  no_show: 'הברזה מתור',
  abusive: 'קללות או פגיעה',
  unpleasant: 'התנהגות לא נעימה',
  other: 'סיבה אחרת',
};

export const BLACKLIST_NOTE_MAX = 500;
/** How much of the customer's own words the bot quotes in its note. */
const QUOTE_MAX = 200;
/** A customer who wrote within this long is still in the same exchange: staff were already told. */
const SILENCE_MS = 24 * 3_600_000;

export interface BlacklistMark {
  reason: BlacklistReasonCode;
  note: string | null;
}

/** Empty text is no note. */
export function cleanNote(note: string | null | undefined): string | null {
  return note?.trim() || null;
}

/** "Another reason" names no reason by itself, so its note is the reason. */
export function noteMissing(reason: BlacklistReasonCode, note: string | null): boolean {
  return reason === 'other' && !note;
}

/** The mark in one line, as staff read it in a notice: the reason, and the studio's note when there is one. */
export function blacklistWarning(mark: BlacklistMark): string {
  const reason = mark.reason === 'other' ? null : BLACKLIST_REASON_LABEL[mark.reason];
  const said = [reason, mark.note].filter(Boolean).join(': ');
  return `לקוח מושחר (${said})`;
}

/** What the bot writes when it puts a customer on the list: their own words, so staff can judge the mark. */
export function botNote(customerWords: string): string {
  const words = customerWords.replace(/\s+/gu, ' ').trim();
  if (!words) return 'הבוט סימן אחרי הודעה פוגענית.';
  const quote = words.length > QUOTE_MAX ? `${words.slice(0, QUOTE_MAX).replace(/[\uD800-\uDBFF]$/u, '')}…` : words;
  return `הבוט סימן אחרי ההודעה: "${quote}"`;
}

/**
 * A customer on the list writes after a day of silence (or for the first time): staff are told who is writing.
 * `previous` is their last message before this one.
 */
export function returnedAfterSilence(previous: Date | null, at: Date): boolean {
  return !previous || at.getTime() - previous.getTime() >= SILENCE_MS;
}
