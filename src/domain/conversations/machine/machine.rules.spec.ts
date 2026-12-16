import { describe, expect, it } from 'vitest';
import { transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { controlMachine } from './machine.rules.js';

describe('controlMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(controlMachine)).toEqual([]);
  });

  it('C1: staff writing in the app takes the conversation', () => {
    expect(transition(controlMachine, 'bot', 'staff_wrote', {}, 'staff')).toMatchObject({ ok: true, to: 'staff' });
  });

  it('C4: returning to the bot re-asks an unanswered question', () => {
    expect(transition(controlMachine, 'staff', 'returned_to_bot', {}, 'staff')).toMatchObject({
      ok: true,
      to: 'bot',
      effects: ['reprompt_if_unanswered'],
    });
  });

  it('the bot escalates with a notice to staff and to the customer', () => {
    expect(transition(controlMachine, 'bot', 'bot_escalated', {}, 'system')).toMatchObject({
      ok: true,
      to: 'staff',
      effects: ['notify_staff', 'tell_customer_staff_will_answer'],
    });
  });

  it('a customer cannot move control', () => {
    expect(transition(controlMachine, 'staff', 'returned_to_bot', {}, 'customer')).toMatchObject({
      ok: false,
      reason: 'actor_not_allowed',
    });
  });

  it('B-60: a pause takes a new time, survives staff writing, and ends by its timer or by staff', () => {
    expect(transition(controlMachine, 'paused', 'paused', {}, 'staff')).toMatchObject({ ok: true, to: 'paused' });
    expect(transition(controlMachine, 'paused', 'staff_wrote', {}, 'staff')).toMatchObject({ ok: true, to: 'paused' });
    expect(transition(controlMachine, 'paused', 'pause_ended', {}, 'timer')).toMatchObject({ ok: true, to: 'bot', effects: ['reprompt_if_unanswered'] });
    expect(transition(controlMachine, 'paused', 'returned_to_bot', {}, 'staff')).toMatchObject({ ok: true, to: 'bot' });
  });

  it('B-60: staff may write to a blocked customer; it stays blocked', () => {
    expect(transition(controlMachine, 'blocked', 'staff_wrote', {}, 'staff')).toMatchObject({ ok: true, to: 'blocked' });
  });

  it('a blocked conversation only leaves by unblocking', () => {
    expect(transition(controlMachine, 'blocked', 'staff_took', {}, 'staff')).toMatchObject({ ok: false, reason: 'event_not_accepted' });
    expect(transition(controlMachine, 'blocked', 'unblocked', {}, 'staff')).toMatchObject({ ok: true, to: 'bot' });
  });
});
