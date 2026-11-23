import type {
  ConversationState,
  ConversationStatus,
} from '../../generated/prisma/enums.js';

/** Who is driving a conversation, and why a person was called. `staffCallReason` only has a value when `status` is `escalated` (or the no-show close below). */
export interface Handoff {
  status: ConversationStatus;
  staffCallReason: string | null;
}

/** States that wait for a person: the bot never answers in them. */
const STAFF_DRIVEN_STATES: ReadonlySet<ConversationState> = new Set([
  'AWAIT_PRICE_OFFER',
  'AWAIT_PAYMENT',
]);

export function handBackToBot(): Handoff {
  return { status: 'bot_active', staffCallReason: null };
}

export function escalate(reason: string): Handoff {
  return { status: 'escalated', staffCallReason: reason };
}

/** Staff speak or take over: the bot goes quiet, and a reason that called them stays until the conversation is handed back. */
export function staffTakesOver(): Pick<Handoff, 'status'> {
  return { status: 'staff_handling' };
}

/** The appointment never happened: the conversation is closed and the inbox keeps the reason in view. */
export function closeAfterNoShow(): Handoff {
  return { status: 'closed', staffCallReason: 'no_show' };
}

/** Who drives the conversation once it is in `state`: a person in the states that wait for one, the bot otherwise. */
export function handoffFor(state: ConversationState): Handoff {
  return STAFF_DRIVEN_STATES.has(state)
    ? { status: 'staff_handling', staffCallReason: null }
    : handBackToBot();
}
