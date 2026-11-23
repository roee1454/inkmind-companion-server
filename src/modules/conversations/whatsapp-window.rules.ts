/** WhatsApp lets a business send free-form messages for this long after the customer's last message. */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function windowExpiresAfter(inboundAt: Date): Date {
  return new Date(inboundAt.getTime() + WHATSAPP_WINDOW_MS);
}

/**
 * Whether free-form messages may go out. No stored expiry means the customer never wrote, so the window is
 * closed and only an approved template can reach them.
 */
export function windowOpen(
  conversation: { whatsappWindowExpiresAt: Date | null } | null,
  now: Date = new Date(),
): boolean {
  const expires = conversation?.whatsappWindowExpiresAt;
  return Boolean(expires && expires.getTime() > now.getTime());
}
