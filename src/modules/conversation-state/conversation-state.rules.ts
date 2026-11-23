import type { ConversationState } from '../../generated/prisma/enums.js';

/**
 * The booking-funnel table: which `state` a conversation may move to from each state. The `status`
 * axis (bot_active / escalated / staff_handling / closed) is who is driving, and is not governed here:
 * escalations legitimately happen from any state. Copied as is from the old `state-machine.ts`
 * (see docs/state-machines.md for the parked redesign).
 */
export const TRANSITIONS: Record<ConversationState, ConversationState[]> = {
  // Greeting / non-pushy advisor. Can go to WANTS_TO_BOOK (explicit intent), COLLECTING_INFO, or COMPLETED.
  NEW: ['WANTS_TO_BOOK', 'COLLECTING_INFO', 'COMPLETED'],
  // Inquiring appointment route (sketch consult vs tattoo). Can go to COLLECTING_INFO, AWAIT_PRICE_OFFER, WAITLIST, NEW, or COMPLETED.
  WANTS_TO_BOOK: [
    'COLLECTING_INFO',
    'AWAIT_PRICE_OFFER',
    'WAITLIST',
    'NEW',
    'COMPLETED',
  ],
  // Info collected → pending hold awaits pricing, or waitlist if full.
  COLLECTING_INFO: ['AWAIT_PRICE_OFFER', 'WAITLIST', 'NEW', 'COMPLETED'],
  // WAITLIST: standby queue. Can go to WANTS_TO_BOOK, COLLECTING_INFO, AWAIT_PAYMENT (when slot offered),
  // AWAIT_PRICE_OFFER (the customer books a slot straight from the waitlist), or COMPLETED.
  WAITLIST: [
    'WANTS_TO_BOOK',
    'COLLECTING_INFO',
    'AWAIT_PRICE_OFFER',
    'AWAIT_PAYMENT',
    'COMPLETED',
  ],
  // Staff priced it → health notice, payment, manual confirm override (Bug 45), or cancelled back to COLLECTING_INFO.
  AWAIT_PRICE_OFFER: [
    'AWAIT_HEALTH_NOTICE',
    'AWAIT_PAYMENT',
    'AWAITING_APPOINTMENT',
    'COLLECTING_INFO',
  ],
  // Health declaration step before payment.
  AWAIT_HEALTH_NOTICE: [
    'AWAIT_PAYMENT',
    'AWAITING_APPOINTMENT',
    'COLLECTING_INFO',
    'COMPLETED',
  ],
  // Deposit confirmed → final summary sent, manual confirm override (Bug 45), or cancellation.
  AWAIT_PAYMENT: [
    'AWAIT_FINAL_CONFIRMATION',
    'AWAITING_APPOINTMENT',
    'COLLECTING_INFO',
  ],
  // Customer confirmed → booked. Back: cancellation, expired hold, or staff re-opening payment/quote.
  AWAIT_FINAL_CONFIRMATION: [
    'AWAITING_APPOINTMENT',
    'AWAIT_PAYMENT',
    'AWAIT_PRICE_OFFER',
    'COLLECTING_INFO',
  ],
  // Appointment done → NPS ask; COMPLETED: closed; COLLECTING_INFO: cancelled; WANTS_TO_BOOK: sketch done -> tattoo booking;
  // PROJECT_IN_PROGRESS: a session of a multi-session project is done and the project goes on;
  // NEW: the customer writes again after the appointment (utils/inbound-routing.ts).
  AWAITING_APPOINTMENT: [
    'AWAIT_NPS_SCORE',
    'COMPLETED',
    'COLLECTING_INFO',
    'WANTS_TO_BOOK',
    'PROJECT_IN_PROGRESS',
    'NEW',
  ],
  // Between sessions of a multi-session project, with nothing booked: booking the next session
  // (WANTS_TO_BOOK / COLLECTING_INFO, or AWAITING_APPOINTMENT when staff booked it in the calendar),
  // feedback or COMPLETED once the project ends, NEW when the project closed while the customer was away.
  PROJECT_IN_PROGRESS: [
    'WANTS_TO_BOOK',
    'COLLECTING_INFO',
    'AWAITING_APPOINTMENT',
    'AWAIT_NPS_SCORE',
    'COMPLETED',
    'NEW',
  ],
  // NEW: no answer within the feedback window, and the customer writes about something else.
  AWAIT_NPS_SCORE: ['COMPLETED', 'NEW'],
  // A returning customer restarts the funnel; AWAIT_NPS_SCORE: the feedback question at the end of a project.
  COMPLETED: ['NEW', 'WANTS_TO_BOOK', 'COLLECTING_INFO', 'AWAIT_NPS_SCORE'],
};

const VALID_STATES = new Set(Object.keys(TRANSITIONS) as ConversationState[]);

/** A stored state, or NEW for anything unknown (matches the agent's fallback). */
export function toConversationState(raw: unknown): ConversationState {
  return VALID_STATES.has(raw as ConversationState)
    ? (raw as ConversationState)
    : 'NEW';
}

export type StateActor = 'bot' | 'staff' | 'system' | 'customer';

/**
 * Where staff may move a conversation from anywhere (logged as an override): re-open
 * pricing, the health notice, payment or scheduling — e.g. quoting an appointment booked by hand in
 * the calendar — or reset the bot to NEW (bot reset).
 */
const STAFF_OVERRIDE_TARGETS: ConversationState[] = [
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAITING_APPOINTMENT',
  'COLLECTING_INFO',
  'NEW',
];

function isStaffOverride(actor: StateActor, to: ConversationState): boolean {
  return actor === 'staff' && STAFF_OVERRIDE_TARGETS.includes(to);
}

/** Whether transition() accepts this move (legal edge, same state, or a staff override). */
export function canTransition(
  from: ConversationState,
  to: ConversationState,
  actor: StateActor,
): boolean {
  return (
    from === to || TRANSITIONS[from].includes(to) || isStaffOverride(actor, to)
  );
}

/** A booking flow waiting on its own hold: pricing, health notice, payment, final confirmation. */
export const HOLD_FLOW_STATES: ConversationState[] = [
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAIT_FINAL_CONFIRMATION',
];
