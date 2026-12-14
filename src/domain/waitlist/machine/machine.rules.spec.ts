import { describe, expect, it } from 'vitest';
import { transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { waitlistMachine, waitlistMachineState, waitlistStatusFor } from './machine.rules.js';

const fresh = { slotOfferedBefore: false, lapsedOffers: 0 };

describe('waitlistMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(waitlistMachine)).toEqual([]);
  });

  it('offers a freed slot and holds it for the entry', () => {
    expect(transition(waitlistMachine, 'waiting', 'slot_freed', fresh, 'system')).toMatchObject({
      ok: true,
      to: 'offered',
      effects: ['hold_slot_for_offer', 'send_offer'],
    });
  });

  it('W7: an unanswered offer goes back to waiting, and the same slot is never offered again', () => {
    expect(transition(waitlistMachine, 'offered', 'offer_timer_due', fresh, 'timer')).toMatchObject({
      ok: true,
      to: 'waiting',
      effects: ['offer_next'],
    });
    expect(transition(waitlistMachine, 'waiting', 'slot_freed', { ...fresh, slotOfferedBefore: true }, 'system')).toMatchObject({
      ok: false,
      reason: 'no_guard_holds',
    });
  });

  it('W8: the second unanswered offer removes the entry with a message', () => {
    expect(transition(waitlistMachine, 'offered', 'offer_timer_due', { ...fresh, lapsedOffers: 1 }, 'timer')).toMatchObject({
      ok: true,
      to: 'removed',
      effects: ['offer_next', 'send_removed'],
    });
  });

  it('a declined offer removes the entry and passes the slot on', () => {
    expect(transition(waitlistMachine, 'offered', 'declined', fresh, 'customer')).toMatchObject({
      ok: true,
      to: 'removed',
      effects: ['offer_next'],
    });
  });
});

describe('waitlist machine and stored status', () => {
  it('every machine state survives a round trip through the stored status', () => {
    for (const s of waitlistMachine.states) expect(waitlistMachineState(waitlistStatusFor(s, 'left'))).toBe(s);
  });

  it('a declined offer is stored as declined', () => {
    expect(waitlistStatusFor('removed', 'declined')).toBe('customer_declined');
  });
});
