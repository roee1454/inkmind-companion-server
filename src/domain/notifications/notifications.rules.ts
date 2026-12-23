/** Pure notification rules. No Nest or Prisma imports. */

/** The app route that opens a conversation. Links are routes of the Companion app, not web URLs. */
export function conversationLink(conversationId: string): string {
  return `/conversations/${conversationId}`;
}

/** The conversation a link opens, or null for any other route. */
export function conversationIdOf(link: string): string | null {
  return /^\/conversations\/([^/?#]+)$/.exec(link)?.[1] ?? null;
}

/** The title of every customer-message push. */
export const WHATSAPP_PUSH_TITLE = 'INKMIND';

/** In UTF-16 units: at most 3 KB of UTF-8, under the 4 KB a push service accepts. */
export const MAX_PUSH_BODY = 1000;

/**
 * "sender: message", as much of the message as fits.
 * The leading right-to-left mark keeps Hebrew order when the name is in Latin letters.
 */
export function whatsAppPushBody(sender: string, message: string): string {
  const line = `\u200F${sender}: ${message.replace(/\s+/g, ' ').trim()}`;
  if (line.length <= MAX_PUSH_BODY) return line;
  // Never leave half of an emoji before the ellipsis.
  const cut = line
    .slice(0, MAX_PUSH_BODY - 1)
    .replace(/[\uD800-\uDBFF]$/, '');
  return `${cut}…`;
}
