import type { ConversationState } from '../../../generated/prisma/enums.js';

/** A booking flow waiting on its own hold: pricing, health notice, payment, final confirmation. */
const HOLD_FLOW_STATES: ConversationState[] = [
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAIT_FINAL_CONFIRMATION',
];

/** Steps where staff, not the bot, answer next: the price and the deposit check. */
const STAFF_STEP_STATES: ConversationState[] = [
  'AWAIT_PRICE_OFFER',
  'AWAIT_PAYMENT',
];

export interface CancellationFacts {
  state: ConversationState;
  cancelled: 'pending' | 'confirmed';
  /** The customer's active appointments left after the cancellation. */
  otherUpcoming: number;
  /** Of those, the holds still waiting (the customer's own or a friend's from a joint booking). */
  otherPending: number;
  /** The cancelled appointment's project already had a session and goes on (a sleeve between sessions). */
  projectInProgress: boolean;
}

/**
 * Where the conversation goes after one of the customer's appointments is cancelled — only when the
 * conversation is actually about that appointment. A customer can have an upcoming session and, at
 * the same time, be booking another piece; cancelling one must not wipe the conversation about the
 * other.
 * - The hold a booking flow was waiting on, with no other hold left → back to collecting details.
 * - The appointment the conversation was waiting for, with nothing else upcoming → between sessions
 *   when its project goes on, else done.
 * - Anything else → the conversation stays where it is.
 */
export function stateAfterCancellation(
  input: CancellationFacts,
): ConversationState | null {
  if (HOLD_FLOW_STATES.includes(input.state))
    return input.cancelled === 'pending' && input.otherPending === 0
      ? 'COLLECTING_INFO'
      : null;
  if (input.state === 'AWAITING_APPOINTMENT' && input.otherUpcoming === 0)
    return input.projectInProgress ? 'PROJECT_IN_PROGRESS' : 'COMPLETED';
  return null;
}

/**
 * After staff confirm a cancellation the customer asked for: booking reopens (COLLECTING_INFO), unless
 * the conversation is about another booking that is still live, which keeps its step and its details.
 */
export function stateAfterStaffCancellation(
  input: Omit<CancellationFacts, 'projectInProgress'>,
): {
  state: ConversationState;
  reopen: boolean;
  status: 'bot_active' | 'staff_handling';
} {
  const keepsStep =
    stateAfterCancellation({ ...input, projectInProgress: false }) === null &&
    (HOLD_FLOW_STATES.includes(input.state) ||
      input.state === 'AWAITING_APPOINTMENT');
  if (!keepsStep)
    return { state: 'COLLECTING_INFO', reopen: true, status: 'bot_active' };
  return {
    state: input.state,
    reopen: false,
    status: STAFF_STEP_STATES.includes(input.state)
      ? 'staff_handling'
      : 'bot_active',
  };
}
