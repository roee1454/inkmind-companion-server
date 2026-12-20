import { defineMachine } from '../../../platform/machines/machine.rules.js';

// BC-087. A question the bot could not answer, waiting for staff while the bot carries on with the booking.
// It never moves the conversation, a request or an appointment. No expiry (Roee, 2026-12-20): every question
// needs an answer, so an unanswered one is reminded, then escalated, and stays open.

export type ParkedQuestionMachineState = 'open' | 'reminded' | 'escalated' | 'answered' | 'resolved' | 'cancelled';

export type ParkedQuestionMachineEvent = 'asked_again' | 'reminder_due' | 'escalate_due' | 'staff_answered' | 'staff_resolved' | 'draft_discarded';

export type ParkedQuestionMachineEffect = 'notify_asked_again' | 'remind_parked' | 'escalate_parked';

/** Waiting for staff: what the app lists and what the bot is told it already passed on. */
export const OPEN_PARKED_STATES = ['open', 'reminded', 'escalated'] as const;

const staff = ['staff'] as const;
const waiting = {
  staff_answered: [{ to: 'answered' as const, actors: staff }],
  staff_resolved: [{ to: 'resolved' as const, actors: staff }],
  // The draft that promised the answer was dropped by staff (supervised level): the customer was never told.
  draft_discarded: [{ to: 'cancelled' as const, actors: ['system' as const] }],
};

export const parkedQuestionMachine = defineMachine<ParkedQuestionMachineState, ParkedQuestionMachineEvent, Record<string, never>, ParkedQuestionMachineEffect>({
  name: 'parked_question',
  states: ['open', 'reminded', 'escalated', 'answered', 'resolved', 'cancelled'],
  initial: ['open'],
  final: ['answered', 'resolved', 'cancelled'],
  on: {
    open: {
      asked_again: [{ to: 'open', actors: ['system'], effects: ['notify_asked_again'] }],
      reminder_due: [{ to: 'reminded', actors: ['timer'], effects: ['remind_parked'] }],
      ...waiting,
    },
    reminded: {
      asked_again: [{ to: 'reminded', actors: ['system'], effects: ['notify_asked_again'] }],
      escalate_due: [{ to: 'escalated', actors: ['timer'], effects: ['escalate_parked'] }],
      ...waiting,
    },
    escalated: {
      asked_again: [{ to: 'escalated', actors: ['system'], effects: ['notify_asked_again'] }],
      ...waiting,
    },
  },
});
