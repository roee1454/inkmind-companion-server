import { defineMachine } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/03-health-form.md. A form belongs to the participant and is signed only by a form
// submission carrying its own id, never by a chat message or a photo.

export type HealthFormMachineState = 'not_required' | 'sent' | 'staff_review' | 'signed' | 'rejected' | 'void';

export type HealthFormMachineEvent =
  | 'submitted'
  | 'resend_requested'
  | 'staff_approved'
  | 'staff_rejected'
  | 'staff_will_talk'
  | 'appointment_ended';

export interface HealthFormMachineFacts {
  /** The submission has an answer that needs staff (health-alerts rules). */
  readonly flagged: boolean;
}

export type HealthFormMachineEffect =
  | 'satisfy_form'
  | 'pause_hold'
  | 'resume_hold'
  | 'open_review_card'
  | 'tell_customer_staff_will_call'
  | 'send_link'
  | 'reject_appointment'
  | 'hand_to_staff';

const staff = ['staff'] as const;
const ended = { appointment_ended: [{ to: 'void', actors: ['system'] }] } as const;

export const healthFormMachine = defineMachine<HealthFormMachineState, HealthFormMachineEvent, HealthFormMachineFacts, HealthFormMachineEffect>({
  name: 'health_form',
  states: ['not_required', 'sent', 'staff_review', 'signed', 'rejected', 'void'],
  initial: ['not_required', 'sent'],
  final: ['not_required', 'signed', 'rejected', 'void'],
  on: {
    sent: {
      submitted: [
        { to: 'staff_review', guard: (f) => f.flagged, actors: ['system'], effects: ['pause_hold', 'open_review_card', 'tell_customer_staff_will_call'] },
        { to: 'signed', actors: ['system'], effects: ['satisfy_form'] },
      ],
      resend_requested: [{ to: 'sent', actors: ['customer'], effects: ['send_link'] }],
      ...ended,
    },
    staff_review: {
      staff_approved: [{ to: 'signed', actors: staff, effects: ['resume_hold', 'satisfy_form'] }],
      staff_rejected: [{ to: 'rejected', actors: staff, effects: ['reject_appointment'] }],
      staff_will_talk: [{ to: 'staff_review', actors: staff, effects: ['hand_to_staff'] }],
      ...ended,
    },
  },
});
