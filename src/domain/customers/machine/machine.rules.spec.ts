import { describe, expect, it } from 'vitest';
import { acceptedEvents, transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { healthFormMachine } from './machine.rules.js';

describe('healthFormMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(healthFormMachine)).toEqual([]);
  });

  it('H2: a customer cannot sign the form by anything they send in the chat', () => {
    expect(transition(healthFormMachine, 'sent', 'submitted', { flagged: false }, 'customer')).toMatchObject({
      ok: false,
      reason: 'actor_not_allowed',
    });
    expect(acceptedEvents(healthFormMachine, 'sent')).not.toContain('staff_approved');
  });

  it('a clean submission signs the form', () => {
    expect(transition(healthFormMachine, 'sent', 'submitted', { flagged: false }, 'system')).toMatchObject({
      ok: true,
      to: 'signed',
      effects: ['satisfy_form'],
    });
  });

  it('H6: a flagged submission stops the clock and waits for staff', () => {
    const r = transition(healthFormMachine, 'sent', 'submitted', { flagged: true }, 'system');
    expect(r).toMatchObject({ ok: true, to: 'staff_review' });
    if (r.ok) expect(r.effects).toEqual(['pause_hold', 'open_review_card', 'tell_customer_staff_will_call']);
  });

  it('staff rejection rejects the appointment', () => {
    expect(transition(healthFormMachine, 'staff_review', 'staff_rejected', { flagged: true }, 'staff')).toMatchObject({
      ok: true,
      to: 'rejected',
      effects: ['reject_appointment'],
    });
  });
});
