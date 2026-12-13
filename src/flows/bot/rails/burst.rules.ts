import type { Message } from '../../../generated/prisma/client.js';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { isVerifiedStaffInstruction } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';

/** A stored message as the rails read it. `id` and `senderType` are absent only in hand-built tests. */
export type BurstMessage = Pick<Message, 'direction' | 'type' | 'body'> &
  Partial<Pick<Message, 'id' | 'senderType' | 'whatsappMessageId'>>;

/** An instruction staff left for the bot: never sent to the customer, so it answers nothing they wrote. */
const isInstruction = (m: BurstMessage) =>
  isVerifiedStaffInstruction({
    sender_type: m.senderType,
    body: m.body,
    whatsapp_message_id: m.whatsappMessageId,
  });

/**
 * Marks that do not show on screen but split a word for a regex: zero-width spaces and joiners, bidi controls,
 * the soft hyphen, variation selectors. Pasted or forwarded WhatsApp text carries them often.
 */
const INVISIBLE =
  /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\uFE00-\uFE0F]/gu;
/** Hebrew points and cantillation; the maqaf, geresh and gershayim are kept (handled below). */
const HEBREW_POINTS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;
const ODD_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
const DOUBLE_QUOTES = /[\u05F4\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]|''/g;
const SINGLE_QUOTES = /[\u05F3\u2018\u2019\u201A\u201B\u2032`\u00B4]/g;

/** Customer text in one spelling, so a keyword matches however the phone typed it. */
export function normalizeCustomerText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(HEBREW_POINTS, '')
    .replace(/־/g, '-')
    .replace(ODD_SPACES, ' ')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"');
}

/** Message types whose body is the customer's own words: the text, a photo's or file's caption, a voice note's transcript. */
export const CUSTOMER_WORD_TYPES: readonly MessageType[] = [
  'text',
  'image',
  'video',
  'audio',
  'document',
];

/** What the customer wrote since the bot last spoke. */
export function unansweredInbound<T extends BurstMessage>(
  messages: readonly T[],
): T[] {
  const lastOutbound = messages.findLastIndex((m) => m.direction !== 'inbound');
  return messages
    .slice(lastOutbound + 1)
    .filter((m) => m.direction === 'inbound');
}

/**
 * What the customer wrote that no turn has answered: every inbound message after the one the last turn answered
 * (`lastProcessedMessageId`), including one stored before the bot's reply because WhatsApp stamped it earlier
 * than our clock stamped the reply. Never before the last message staff wrote to the customer, since they
 * answered what came before (an instruction they left for the bot answers nothing). When the answered message is not in the window (none yet, or an earlier booking session), what came
 * after the last outbound message.
 */
export function customerBurst<T extends BurstMessage>(
  messages: readonly T[],
  lastProcessedMessageId: string | null | undefined,
): T[] {
  const answered = lastProcessedMessageId
    ? messages.findIndex((m) => m.id === lastProcessedMessageId)
    : -1;
  const from =
    answered >= 0
      ? answered
      : messages.findLastIndex(
          (m) => m.direction !== 'inbound' && !isInstruction(m),
        );
  const lastStaff = messages.findLastIndex(
    (m) => m.senderType === 'staff' && !isInstruction(m),
  );
  return messages
    .slice(Math.max(from, lastStaff) + 1)
    .filter((m) => m.direction === 'inbound');
}

/** The customer's words in these messages, one line per message, normalized for matching. */
export function burstText(messages: readonly BurstMessage[]): string {
  return messages
    .filter(
      (m) => m.direction === 'inbound' && CUSTOMER_WORD_TYPES.includes(m.type),
    )
    .map((m) => normalizeCustomerText(m.body ?? '').trim())
    .filter(Boolean)
    .join('\n');
}
