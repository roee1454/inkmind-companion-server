import { defineMachine } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/06-control.md. Who answers the customer. It never changes the state of a request,
// an appointment or a deposit. The bot level (off, supervised, free) is a setting, not a state.

export type ControlMachineState = 'bot' | 'staff' | 'paused' | 'blocked';

export type ControlMachineEvent =
  | 'staff_wrote'
  | 'staff_took'
  | 'bot_escalated'
  | 'returned_to_bot'
  | 'staff_idle_due'
  | 'paused'
  | 'pause_ended'
  | 'blocked'
  | 'unblocked';

export type ControlMachineEffect =
  | 'notify_staff'
  | 'tell_customer_staff_will_answer'
  | 'reprompt_if_unanswered'
  | 'push_staff_reminder';

const staff = ['staff'] as const;

export const controlMachine = defineMachine<ControlMachineState, ControlMachineEvent, Record<string, never>, ControlMachineEffect>({
  name: 'control',
  states: ['bot', 'staff', 'paused', 'blocked'],
  initial: ['bot'],
  final: [],
  on: {
    bot: {
      staff_wrote: [{ to: 'staff', actors: staff }],
      staff_took: [{ to: 'staff', actors: staff }],
      bot_escalated: [{ to: 'staff', actors: ['system'], effects: ['notify_staff', 'tell_customer_staff_will_answer'] }],
      paused: [{ to: 'paused', actors: staff }],
      blocked: [{ to: 'blocked', actors: staff }],
    },
    staff: {
      staff_wrote: [{ to: 'staff', actors: staff }],
      returned_to_bot: [{ to: 'bot', actors: staff, effects: ['reprompt_if_unanswered'] }],
      staff_idle_due: [{ to: 'staff', actors: ['timer'], effects: ['push_staff_reminder'] }],
      paused: [{ to: 'paused', actors: staff }],
      blocked: [{ to: 'blocked', actors: staff }],
    },
    // B-60: a pause keeps the bot and its timer messages silent until its time; staff writing does not end it.
    paused: {
      pause_ended: [{ to: 'bot', actors: ['timer'], effects: ['reprompt_if_unanswered'] }],
      paused: [{ to: 'paused', actors: staff }],
      staff_wrote: [{ to: 'paused', actors: staff }],
      staff_took: [{ to: 'staff', actors: staff }],
      returned_to_bot: [{ to: 'bot', actors: staff, effects: ['reprompt_if_unanswered'] }],
      blocked: [{ to: 'blocked', actors: staff }],
    },
    // B-60: a blocked customer's messages are kept and nobody is told; staff may still write to them.
    blocked: {
      staff_wrote: [{ to: 'blocked', actors: staff }],
      unblocked: [{ to: 'bot', actors: staff }],
    },
  },
});
