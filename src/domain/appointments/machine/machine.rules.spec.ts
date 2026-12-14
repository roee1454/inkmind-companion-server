import { describe, expect, it } from 'vitest';
import { transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { appointmentMachine, appointmentMachineState, appointmentStatusFor, type AppointmentMachineFacts } from './machine.rules.js';

const facts = (over: Partial<AppointmentMachineFacts> = {}): AppointmentMachineFacts => ({
  requirementsMet: false,
  staffReviewPending: false,
  aboveCancelCutoff: true,
  closable: true,
  ...over,
});

describe('appointmentMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(appointmentMachine)).toEqual([]);
  });

  it('A5: the hold does not expire while staff review a proof', () => {
    const r = transition(appointmentMachine, 'held', 'hold_timer_due', facts({ staffReviewPending: true }), 'timer');
    expect(r).toMatchObject({ ok: true, to: 'held', effects: ['notify_staff'] });
  });

  it('expires the hold when nothing waits for staff', () => {
    const r = transition(appointmentMachine, 'held', 'hold_timer_due', facts(), 'timer');
    expect(r).toMatchObject({ ok: true, to: 'hold_expired', effects: ['release_slot', 'send_hold_expired'] });
  });

  it('A6: a timer that fires after confirmation does nothing', () => {
    expect(transition(appointmentMachine, 'confirmed', 'hold_timer_due', facts(), 'timer')).toMatchObject({
      ok: false,
      reason: 'event_not_accepted',
    });
  });

  it('A7: confirms as soon as the requirements are met, and cancels the hold timer', () => {
    const r = transition(appointmentMachine, 'held', 'requirements_met', facts({ requirementsMet: true }), 'system');
    expect(r).toMatchObject({ ok: true, to: 'confirmed' });
    if (r.ok) expect(r.effects[0]).toBe('cancel_hold_timer');
    expect(transition(appointmentMachine, 'held', 'requirements_met', facts(), 'system')).toMatchObject({
      ok: false,
      reason: 'no_guard_holds',
    });
  });

  it('A13: cancels above the cutoff and opens a deposit settlement', () => {
    const r = transition(appointmentMachine, 'confirmed', 'cancel_confirmed', facts(), 'customer');
    expect(r).toMatchObject({ ok: true, to: 'cancelled_by_customer' });
    if (r.ok) expect(r.effects).toContain('settle_deposit_card');
  });

  it('A14: below the cutoff the appointment stays and staff take over', () => {
    const r = transition(appointmentMachine, 'confirmed', 'cancel_confirmed', facts({ aboveCancelCutoff: false }), 'customer');
    expect(r).toMatchObject({ ok: true, to: 'confirmed', effects: ['hand_to_staff'] });
  });

  it('completes only when the session can be closed, and only by staff', () => {
    expect(transition(appointmentMachine, 'confirmed', 'staff_marked_completed', facts({ closable: false }), 'staff')).toMatchObject({
      ok: false,
      reason: 'no_guard_holds',
    });
    expect(transition(appointmentMachine, 'confirmed', 'staff_marked_completed', facts(), 'customer')).toMatchObject({
      ok: false,
      reason: 'actor_not_allowed',
    });
  });

  it('nothing moves a final appointment', () => {
    expect(transition(appointmentMachine, 'completed', 'studio_cancelled', facts(), 'staff')).toMatchObject({
      ok: false,
      reason: 'final_state',
    });
  });
});

describe('appointment machine and stored status', () => {
  it('every machine state survives a round trip through the stored status', () => {
    for (const s of appointmentMachine.states) {
      const { status, cancelledBy } = appointmentStatusFor(s);
      expect(appointmentMachineState({ status, cancelledBy: cancelledBy ?? null })).toBe(s);
    }
  });

  it('a legacy cancellation by the system reads as cancelled by the studio', () => {
    expect(appointmentMachineState({ status: 'cancelled', cancelledBy: 'system' })).toBe('cancelled_by_studio');
  });
});
