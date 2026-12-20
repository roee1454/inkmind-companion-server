import type { AppointmentMachineFacts, AppointmentMachineState } from '../../domain/appointments/machine/machine.rules.js';
import type { HealthFormMachineEvent, HealthFormMachineState } from '../../domain/customers/machine/machine.rules.js';
import type { DepositMachineEvent, DepositMachineState } from '../../domain/payments/machine/machine.rules.js';

// How the machines answer each other (docs/bot-spec README, "reactions"): a move of one entity becomes
// an event of another, in the same transaction. The engine skips a reaction its target does not accept.

/** One move the engine made, with the effects the caller runs after commit (messages, cards, timers). */
export interface EngineStep {
  entity: 'booking_requests' | 'appointments' | 'deposits' | 'health_forms' | 'waitlist' | 'conversations' | 'parked_questions';
  id: string;
  event: string;
  from: string;
  to: string;
  effects: readonly string[];
}

/** Waitlist effects said to that entry's customer alone, after commit (docs/bot-spec/05). */
/** A slot with no estimate yet (a consultation) is checked as two hours, as the appointment will be booked. */
export const DEFAULT_SLOT_MINUTES = 120;

/**
 * B-14: two customers confirmed the same slot at once. The second hold finds the first one committed (holds of
 * one artist are serialized in the database) and the turn checks its slot again.
 */
export class SlotTakenMeanwhileError extends Error {
  constructor(readonly start: Date) {
    super(`slot ${start.toISOString()} was taken meanwhile`);
  }
}

/** A newer customer message arrived before the turn saved anything: it is thrown away and run again with all the messages. */
export class TurnSupersededError extends Error {
  constructor() {
    super('turn superseded by a newer message');
  }
}

const WAITLIST_NOTICES = new Set(['send_offer', 'send_removed', 'send_expired']);

export function isWaitlistNotice(step: EngineStep): boolean {
  return step.entity === 'waitlist' && step.effects.some((e) => WAITLIST_NOTICES.has(e));
}

/** Timer events of a booking request need no facts; these hold no guard open by accident. */
export const TIMER_FACTS = {
  kind: null,
  artistAway: false,
  bigPiece: false,
  detailsComplete: false,
  vagueAfterFollowUp: false,
  slotCheck: 'invalid',
  staffApproval: true,
} as const;

export type DepositReaction = DepositMachineEvent | null;
export type HealthFormReaction = HealthFormMachineEvent | null;

/** What the deposit and the health form hear when an appointment reaches `to`. */
export function reactionsToAppointment(to: AppointmentMachineState): { deposit: DepositReaction; healthForm: HealthFormReaction } {
  switch (to) {
    case 'cancelled_by_customer':
    case 'cancelled_by_studio':
    case 'hold_expired':
    case 'no_show':
      return { deposit: 'appointment_cancelled', healthForm: 'appointment_ended' };
    case 'moved':
      // The deposit is not touched: it moves to the new appointment as it stands (BC-040).
      return { deposit: null, healthForm: 'appointment_ended' };
    case 'completed':
      return { deposit: 'appointment_completed', healthForm: 'appointment_ended' };
    default:
      return { deposit: null, healthForm: null };
  }
}

export interface RequirementsInput {
  healthForm: HealthFormMachineState | null;
  deposit: DepositMachineState | null;
}

/** No row means not required: a customer with a valid declaration, or a kind without a deposit. */
export function requirementsMet({ healthForm, deposit }: RequirementsInput): boolean {
  return (healthForm === null || healthForm === 'signed') && (deposit === null || deposit === 'verified');
}

export function appointmentFacts(input: {
  healthForm: HealthFormMachineState | null;
  deposit: DepositMachineState | null;
  startTime: Date;
  now: Date;
  cancellationCutoffHours: number;
  kind: 'consultation' | 'session' | 'touch_up';
  finalPrice: number | null;
  chargeWaived: boolean;
}): AppointmentMachineFacts {
  return {
    requirementsMet: requirementsMet(input),
    staffReviewPending: input.deposit === 'proof_received' || input.healthForm === 'staff_review',
    aboveCancelCutoff: input.startTime.getTime() - input.now.getTime() > input.cancellationCutoffHours * 3_600_000,
    closable: input.kind === 'consultation' || input.finalPrice !== null || input.chargeWaived,
  };
}

/** The deposit a new appointment needs: none, or its amount and whether it waits for the form first. */
export function depositFor(
  kind: 'consultation' | 'session' | 'touch_up',
  amounts: { depositConsultation: number | null; depositSession: number | null; depositTouchUp: number | null },
  formNeeded: boolean,
): { amount: number; state: 'awaiting_form' | 'required' } | null {
  const amount = { consultation: amounts.depositConsultation, session: amounts.depositSession, touch_up: amounts.depositTouchUp }[kind];
  if (amount === null) return null;
  return { amount, state: formNeeded ? 'awaiting_form' : 'required' };
}
