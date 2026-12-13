import type {
  Conversation,
  Message,
} from '../../../generated/prisma/client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import { toConversationState } from '../../../domain/conversations/state/state.rules.js';

/**
 * Quiet time after a customer's last message before the bot answers, so a burst (several lines, a few
 * photos) is read as one message and the bot never replies before it has seen the whole conversation.
 */
export const INBOUND_MESSAGE_DEBOUNCE_MS = 10_000;

/** How many of the newest messages the model reads. */
export const BOT_HISTORY_LIMIT = 24;

/**
 * Conversation statuses the bot still turns for. `escalated` keeps a restricted tool set elsewhere (see
 * `getAllowedToolNames`); `staff_handling` and `closed` mean a human took over, so the bot stays silent.
 */
export const BOT_TURN_STATUSES: ReadonlySet<string> = new Set(['bot_active']);

/** A stored message in the shape the history code reads. */
export const toHistoryRecord = (m: Message) => ({
  id: m.id,
  body: m.body ?? '',
  type: m.type,
  direction: m.direction,
  sender_type: m.senderType,
  whatsapp_message_id: m.whatsappMessageId,
  timestamp: m.timestamp.toISOString(),
});

/** With a booking session start, the history is this session only (unless that leaves nothing). */
export function isolateBookingSession(
  messages: Message[],
  sessionStartedAt: Date | null,
): Message[] {
  if (!sessionStartedAt) return messages;
  const startMs = sessionStartedAt.getTime();
  const current = messages.filter((m) => m.timestamp.getTime() >= startMs);
  return current.length > 0 ? current : messages;
}

/**
 * A customer wrote while the conversation waits for staff: say once that the message arrived, then stay quiet
 * until staff answer. True when the customer wrote last and the last thing the bot said was not already that.
 */
export function shouldAcknowledgeWaiting(
  messages: Pick<Message, 'direction' | 'body'>[],
  acknowledgements: readonly string[],
): boolean {
  const last = messages.at(-1);
  if (last?.direction !== 'inbound') return false;
  const lastOutbound = messages.findLast((m) => m.direction === 'outbound');
  return !lastOutbound || !acknowledgements.includes(lastOutbound.body ?? '');
}

export function latestInboundId(messages: Message[]): string | undefined {
  const inbound = messages.filter((m) => m.direction === 'inbound');
  return inbound[inbound.length - 1]?.id;
}

/** Rapid consecutive webhook hits queue two turns for one message: the second finds it already answered. */
export function isRepeatedTurn(
  conversation: Pick<Conversation, 'lastProcessedMessageId'>,
  latestInbound: string | undefined,
  force: boolean | undefined,
): boolean {
  return (
    !force &&
    Boolean(latestInbound) &&
    conversation.lastProcessedMessageId === latestInbound
  );
}

/**
 * Whether the reply may still go out. The conversation may have changed during generation: staff took
 * over, or triggered an action that moved its state.
 */
export function mayStillSend(
  fresh: Pick<Conversation, 'status' | 'state' | 'isStaffCalled'> | null,
  live: {
    conversationStatus?: string;
    staffCallReason?: string | null;
    conversationState: ConversationState;
  },
): boolean {
  if (!fresh) return false;
  const isBotEscalated =
    live.conversationStatus === 'escalated' && Boolean(live.staffCallReason);
  const validStatus =
    BOT_TURN_STATUSES.has(fresh.status) ||
    (isBotEscalated && fresh.status === 'escalated');
  const externalStaffIntervention =
    Boolean(fresh.isStaffCalled) && !isBotEscalated;
  return (
    validStatus &&
    toConversationState(fresh.state) === live.conversationState &&
    !externalStaffIntervention
  );
}
