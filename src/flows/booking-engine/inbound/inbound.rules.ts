// How a customer's messages reach the new engine (docs/bot-spec 06-control and README: bot levels).

/**
 * The customer's messages still waiting for an answer, read as one (X3); the files among them (photos,
 * documents) are passed on by id. `messages` are in the order they reached the server.
 *
 * B-15, B-59: a message is answered once a bot turn read it (`lastReadId`, the turn log's message) or staff
 * wrote after it. A bot message alone does not answer what came in while that turn was running, nor what
 * came in the same second (Meta's timestamps are whole seconds). Without a turn in view (old conversations),
 * any outbound message answers what is before it.
 */
export function pendingCustomerText(
  messages: readonly { id: string; direction: 'inbound' | 'outbound'; type: string; body: string | null; senderType?: string }[],
  lastReadId: string | null = null,
): { text: string; lastId: string; ids: string[]; mediaIds: string[]; unheard: number } | null {
  const read = lastReadId ? messages.findIndex((m) => m.id === lastReadId) : -1;
  let answered = -1;
  messages.forEach((m, i) => {
    if (m.direction !== 'outbound') return;
    if (read === -1 || m.senderType === 'staff') answered = i;
  });
  answered = Math.max(answered, read);
  // B-94: a reaction (👍 on a bot message) is not an answer to anything; it is never read as a yes.
  const pending = messages.slice(answered + 1).filter((m) => m.direction === 'inbound' && m.type !== 'reaction');
  const texts = pending.filter((m) => m.body?.trim()).map((m) => (m.type === 'audio' ? `[הודעה קולית] ${m.body!.trim()}` : m.body!.trim()));
  const mediaIds = pending.filter((m) => MEDIA_TYPES.has(m.type)).map((m) => m.id);
  // A voice note that could not be transcribed is still a message that waits for an answer (B-01).
  const unheard = pending.filter((m) => m.type === 'audio' && !m.body?.trim()).length;
  if (!texts.length && !mediaIds.length && !unheard) return null;
  return { text: texts.join('\n'), lastId: pending[pending.length - 1]!.id, ids: pending.map((m) => m.id), mediaIds, unheard };
}

const MEDIA_TYPES = new Set(['image', 'document', 'video']);

/**
 * What the bot reads as a message's text: a voice note's transcript, since its body is empty (BC-070); the body for
 * everything else. Null for a voice note not yet heard.
 */
export function readableBody(m: { type: string; body: string | null; transcript: string | null }): string | null {
  return m.type === 'audio' ? m.transcript : m.body;
}

const MEDIA_MARK: Record<string, string> = { image: '[תמונה]', video: '[סרטון]', document: '[קובץ]' };

/**
 * One line of the conversation as the interpreter and the phraser read it. A picture or file is a line of its own
 * ("[תמונה]", with its caption), so the bot knows what was sent and does not ask for it again; the file itself is never read.
 */
export function lineText(m: { type: string; body: string | null }): string {
  const text = m.body?.trim() ?? '';
  const mark = MEDIA_MARK[m.type];
  return mark ? `${mark} ${text}`.trim() : text;
}

export type Delivery = 'send' | 'draft' | 'none';

/** Who answers: only a conversation the bot controls gets a reply, sent at level free and drafted for staff at supervised. */
export function deliveryFor(control: 'bot' | 'staff' | 'paused' | 'blocked', level: 'off' | 'supervised' | 'free'): Delivery {
  if (control !== 'bot' || level === 'off') return 'none';
  return level === 'free' ? 'send' : 'draft';
}

/** A new message that never changes what the bot would answer: a reaction, emoji only, or a plain thank-you. */
const THANKS = new Set(['תודה', 'תודה רבה', 'תודה לך', 'תודה רבה לך', 'thanks', 'thank you', 'thx']);

export function isAcknowledgement(m: { type: string; body: string | null }): boolean {
  if (m.type === 'reaction') return true;
  if (m.type !== 'text') return false;
  const bare = (m.body ?? '').toLowerCase().replace(/[\p{Extended_Pictographic}\p{P}\p{S}\s]+/gu, ' ').trim();
  return !bare || THANKS.has(bare);
}

/** How many times one burst of messages may restart the turn: after that the bot answers what it has (the next turn reads the rest). */
export const MAX_TURN_RESTARTS = 2;
