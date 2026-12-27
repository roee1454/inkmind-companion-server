import { defineMachine } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/02-appointment.md. An appointment is born held and becomes confirmed only when its
// health form and deposit are both satisfied; that fact comes in, the machine never computes it.

export type AppointmentMachineState =
  | 'held'
  | 'confirmed'
  | 'completed'
  | 'no_show'
  | 'cancelled_by_customer'
  | 'cancelled_by_studio'
  | 'hold_expired'
  | 'moved';

export type AppointmentMachineEvent =
  | 'requirements_met'
  | 'hold_reminder_due'
  | 'hold_timer_due'
  | 'change_requested'
  | 'cancel_confirmed'
  | 'staff_cancel_approved'
  | 'reschedule_requested'
  | 'replacement_confirmed'
  | 'studio_cancelled'
  | 'health_form_rejected'
  | 'reminder_due'
  | 'arrival_due'
  | 'end_passed'
  | 'staff_marked_arrived'
  | 'staff_marked_completed'
  | 'staff_marked_no_show';

export interface AppointmentMachineFacts {
  /** The health form is signed or not required, and the deposit is verified or not required. */
  readonly requirementsMet: boolean;
  /** A proof of payment or a flagged health form waits for staff: the hold clock is stopped. */
  readonly staffReviewPending: boolean;
  /** More than `cancellationCutoffHours` remain before the appointment. */
  readonly aboveCancelCutoff: boolean;
  /** A session has a final price or a waived charge; a consultation needs neither. */
  readonly closable: boolean;
}

export type AppointmentMachineEffect =
  | 'cancel_hold_timer'
  | 'schedule_reminders'
  | 'send_booking_confirmed'
  | 'send_hold_reminder'
  | 'release_slot'
  | 'send_hold_expired'
  | 'notify_staff'
  | 'carry_requirements_to_request'
  | 'send_cancelled'
  | 'settle_deposit_card'
  | 'hand_to_staff'
  | 'open_reschedule_request'
  | 'transfer_deposit'
  | 'send_studio_apology'
  | 'offer_new_slots'
  | 'refund_deposit'
  | 'send_reminder'
  | 'ask_staff_arrived'
  | 'close_arrival_card'
  | 'ask_staff_to_mark'
  | 'apply_deposit'
  | 'schedule_follow_up';

const customer = ['customer'] as const;
const staff = ['staff'] as const;
const timer = ['timer'] as const;
const system = ['system'] as const;

export const appointmentMachine = defineMachine<
  AppointmentMachineState,
  AppointmentMachineEvent,
  AppointmentMachineFacts,
  AppointmentMachineEffect
>({
  name: 'appointment',
  states: ['held', 'confirmed', 'completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_studio', 'hold_expired', 'moved'],
  initial: ['held'],
  final: ['completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_studio', 'hold_expired', 'moved'],
  on: {
    held: {
      requirements_met: [
        { to: 'confirmed', guard: (f) => f.requirementsMet, actors: system, effects: ['cancel_hold_timer', 'schedule_reminders', 'send_booking_confirmed'] },
      ],
      hold_reminder_due: [{ to: 'held', actors: timer, effects: ['send_hold_reminder'] }],
      hold_timer_due: [
        // The clock should be stopped while staff review; if it fires anyway, staff are told and nothing expires.
        { to: 'held', guard: (f) => f.staffReviewPending, actors: timer, effects: ['notify_staff'] },
        { to: 'hold_expired', actors: timer, effects: ['release_slot', 'send_hold_expired'] },
      ],
      change_requested: [{ to: 'moved', actors: customer, effects: ['release_slot', 'carry_requirements_to_request'] }],
      // A waitlist slot taken while the hold runs (W4): the new appointment is held, its deposit already moved.
      replacement_confirmed: [{ to: 'moved', actors: system, effects: ['release_slot'] }],
      cancel_confirmed: [{ to: 'cancelled_by_customer', actors: customer, effects: ['release_slot', 'send_cancelled', 'settle_deposit_card'] }],
      studio_cancelled: [{ to: 'cancelled_by_studio', actors: staff, effects: ['release_slot', 'send_studio_apology', 'offer_new_slots', 'settle_deposit_card'] }],
      health_form_rejected: [{ to: 'cancelled_by_studio', actors: system, effects: ['release_slot', 'refund_deposit'] }],
    },
    confirmed: {
      cancel_confirmed: [
        { to: 'cancelled_by_customer', guard: (f) => f.aboveCancelCutoff, actors: customer, effects: ['release_slot', 'send_cancelled', 'settle_deposit_card'] },
        { to: 'confirmed', actors: customer, effects: ['hand_to_staff'] },
      ],
      staff_cancel_approved: [{ to: 'cancelled_by_customer', actors: staff, effects: ['release_slot', 'send_cancelled', 'settle_deposit_card'] }],
      reschedule_requested: [
        { to: 'confirmed', guard: (f) => f.aboveCancelCutoff, actors: customer, effects: ['open_reschedule_request'] },
        { to: 'confirmed', actors: customer, effects: ['hand_to_staff'] },
      ],
      replacement_confirmed: [{ to: 'moved', actors: system, effects: ['release_slot', 'transfer_deposit'] }],
      studio_cancelled: [{ to: 'cancelled_by_studio', actors: staff, effects: ['release_slot', 'send_studio_apology', 'offer_new_slots', 'settle_deposit_card'] }],
      reminder_due: [{ to: 'confirmed', actors: timer, effects: ['send_reminder'] }],
      // BC-188: half an hour after the start with no word from the customer.
      arrival_due: [{ to: 'confirmed', actors: timer, effects: ['ask_staff_arrived'] }],
      staff_marked_arrived: [{ to: 'confirmed', actors: staff, effects: ['close_arrival_card'] }],
      end_passed: [{ to: 'confirmed', actors: timer, effects: ['ask_staff_to_mark'] }],
      staff_marked_completed: [{ to: 'completed', guard: (f) => f.closable, actors: staff, effects: ['apply_deposit', 'schedule_follow_up'] }],
      staff_marked_no_show: [{ to: 'no_show', actors: staff, effects: ['settle_deposit_card'] }],
    },
  },
});

/** The machine state of a stored appointment; `cancelledBy` tells the cancelled states apart. */
export function appointmentMachineState(row: {
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
  cancelledBy: 'customer' | 'studio' | 'system' | 'hold_expired' | 'moved' | null;
}): AppointmentMachineState {
  switch (row.status) {
    case 'pending':
      return 'held';
    case 'cancelled':
      if (row.cancelledBy === 'customer') return 'cancelled_by_customer';
      if (row.cancelledBy === 'hold_expired') return 'hold_expired';
      if (row.cancelledBy === 'moved') return 'moved';
      return 'cancelled_by_studio';
    default:
      return row.status;
  }
}

/** The stored status, and who cancelled, for a machine state. */
export function appointmentStatusFor(state: AppointmentMachineState): {
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
  cancelledBy?: 'customer' | 'studio' | 'hold_expired' | 'moved';
} {
  switch (state) {
    case 'held':
      return { status: 'pending' };
    case 'cancelled_by_customer':
      return { status: 'cancelled', cancelledBy: 'customer' };
    case 'cancelled_by_studio':
      return { status: 'cancelled', cancelledBy: 'studio' };
    case 'hold_expired':
      return { status: 'cancelled', cancelledBy: 'hold_expired' };
    case 'moved':
      return { status: 'cancelled', cancelledBy: 'moved' };
    default:
      return { status: state };
  }
}
