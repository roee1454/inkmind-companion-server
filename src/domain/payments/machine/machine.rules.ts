import { defineMachine } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/04-deposit.md. The bot judges nothing about money: every file or "I paid" becomes a
// proof for staff, and only staff move a deposit to verified.

export type DepositMachineState =
  | 'not_required'
  | 'awaiting_form'
  | 'required'
  | 'proof_received'
  | 'verified'
  | 'to_settle'
  | 'applied'
  | 'refunded'
  | 'forfeited'
  | 'credited'
  | 'transferred'
  | 'void';

export type DepositMachineEvent =
  | 'form_satisfied'
  | 'proof_submitted'
  | 'staff_verified'
  | 'staff_rejected'
  | 'staff_marked_unrelated'
  | 'review_timer_due'
  | 'appointment_completed'
  | 'appointment_cancelled'
  | 'appointment_moved'
  | 'staff_refunded'
  | 'staff_forfeited'
  | 'staff_credited';

export interface DepositMachineFacts {
  /** Rejections of proofs on this deposit so far, before this one. */
  readonly rejections: number;
  /** Review reminders since the proof came in, before this one: the customer hears "being checked" once (B-66). */
  readonly reviewReminders?: number;
  /** The appointment's health form is not signed yet, so the deposit's turn has not come. */
  readonly formPending?: boolean;
  /** The customer was already told how much to pay and how. A proof sent before the form was signed comes first. */
  readonly detailsSent?: boolean;
}

export type DepositMachineEffect =
  | 'send_payment_details'
  | 'pause_hold'
  | 'resume_hold'
  | 'open_proof_card'
  | 'ack_proof'
  | 'remind_to_sign'
  | 'attach_proof'
  | 'check_appointment_requirements'
  | 'send_rejection_reason'
  | 'hand_to_staff'
  | 'keep_file_as_reference'
  | 'remind_staff'
  | 'tell_customer_in_review'
  | 'open_settlement_card';

const staff = ['staff'] as const;
const system = ['system'] as const;
const pending = (f: DepositMachineFacts) => f.formPending === true;
const proof = { to: 'proof_received', actors: ['customer'], effects: ['pause_hold', 'open_proof_card', 'ack_proof'] } as const;

export const depositMachine = defineMachine<DepositMachineState, DepositMachineEvent, DepositMachineFacts, DepositMachineEffect>({
  name: 'deposit',
  states: ['not_required', 'awaiting_form', 'required', 'proof_received', 'verified', 'to_settle', 'applied', 'refunded', 'forfeited', 'credited', 'transferred', 'void'],
  initial: ['not_required', 'awaiting_form', 'required'],
  final: ['not_required', 'applied', 'refunded', 'forfeited', 'credited', 'transferred', 'void'],
  on: {
    awaiting_form: {
      form_satisfied: [{ to: 'required', actors: system, effects: ['send_payment_details'] }],
      proof_submitted: [{ ...proof, effects: [...proof.effects, 'remind_to_sign'] }],
      appointment_cancelled: [{ to: 'void', actors: system }],
    },
    required: {
      proof_submitted: [proof],
      appointment_cancelled: [{ to: 'void', actors: system }],
    },
    proof_received: {
      proof_submitted: [{ to: 'proof_received', actors: ['customer'], effects: ['attach_proof', 'ack_proof'] }],
      // B-64: the hold clock runs again; when the requirements are met the appointment is confirmed and it goes stale.
      staff_verified: [{ to: 'verified', actors: staff, effects: ['resume_hold', 'check_appointment_requirements'] }],
      // A proof that did not count puts the deposit back where it was: before the form it waits its turn, so signing asks for it.
      staff_rejected: [
        { to: 'awaiting_form', guard: (f) => f.rejections >= 2 && pending(f), actors: staff, effects: ['resume_hold', 'send_rejection_reason', 'hand_to_staff'] },
        { to: 'awaiting_form', guard: pending, actors: staff, effects: ['resume_hold', 'send_rejection_reason'] },
        { to: 'required', guard: (f) => f.rejections >= 2, actors: staff, effects: ['resume_hold', 'send_rejection_reason', 'hand_to_staff'] },
        { to: 'required', guard: (f) => f.detailsSent === false, actors: staff, effects: ['resume_hold', 'send_rejection_reason', 'send_payment_details'] },
        { to: 'required', actors: staff, effects: ['resume_hold', 'send_rejection_reason'] },
      ],
      staff_marked_unrelated: [
        { to: 'awaiting_form', guard: pending, actors: staff, effects: ['resume_hold', 'keep_file_as_reference'] },
        { to: 'required', actors: staff, effects: ['resume_hold', 'keep_file_as_reference', 'send_payment_details'] },
      ],
      review_timer_due: [
        { to: 'proof_received', guard: (f) => (f.reviewReminders ?? 0) >= 1, actors: ['timer'], effects: ['remind_staff'] },
        { to: 'proof_received', actors: ['timer'], effects: ['remind_staff', 'tell_customer_in_review'] },
      ],
      appointment_cancelled: [{ to: 'to_settle', actors: system, effects: ['open_settlement_card'] }],
    },
    verified: {
      appointment_completed: [{ to: 'applied', actors: system }],
      appointment_cancelled: [{ to: 'to_settle', actors: system, effects: ['open_settlement_card'] }],
      appointment_moved: [{ to: 'transferred', actors: system }],
    },
    to_settle: {
      staff_refunded: [{ to: 'refunded', actors: staff }],
      staff_forfeited: [{ to: 'forfeited', actors: staff }],
      staff_credited: [{ to: 'credited', actors: staff }],
    },
  },
});
