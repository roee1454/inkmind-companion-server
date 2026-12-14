// How a customer's messages reach the new engine (docs/bot-spec 06-control and README: bot levels).

/**
 * Bot messages answer everything before them; the customer's text messages after the last one are read
 * as one (X3), and the files among them (photos, documents) are passed on by id.
 */
export function pendingCustomerText(
  messages: readonly { id: string; direction: 'inbound' | 'outbound'; type: string; body: string | null }[],
): { text: string; lastId: string; mediaIds: string[] } | null {
  let lastOut = -1;
  messages.forEach((m, i) => {
    if (m.direction === 'outbound') lastOut = i;
  });
  const pending = messages.slice(lastOut + 1).filter((m) => m.direction === 'inbound');
  const texts = pending.filter((m) => m.body?.trim()).map((m) => m.body!.trim());
  const mediaIds = pending.filter((m) => MEDIA_TYPES.has(m.type)).map((m) => m.id);
  if (!texts.length && !mediaIds.length) return null;
  return { text: texts.join('\n'), lastId: pending[pending.length - 1]!.id, mediaIds };
}

const MEDIA_TYPES = new Set(['image', 'document', 'video']);

export type Delivery = 'send' | 'draft' | 'none';

/** Who answers: only a conversation the bot controls gets a reply, sent at level free and drafted for staff at supervised. */
export function deliveryFor(control: 'bot' | 'staff' | 'paused' | 'blocked', level: 'off' | 'supervised' | 'free'): Delivery {
  if (control !== 'bot' || level === 'off') return 'none';
  return level === 'free' ? 'send' : 'draft';
}
