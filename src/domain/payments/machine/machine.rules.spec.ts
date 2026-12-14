import { describe, expect, it } from 'vitest';
import { transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { depositMachine } from './machine.rules.js';

describe('depositMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(depositMachine)).toEqual([]);
  });

  it('a file before the form is signed is kept as a proof, with a reminder to sign', () => {
    const r = transition(depositMachine, 'awaiting_form', 'proof_submitted', { rejections: 0 }, 'customer');
    expect(r).toMatchObject({ ok: true, to: 'proof_received' });
    if (r.ok) expect(r.effects).toEqual(['pause_hold', 'open_proof_card', 'ack_proof', 'remind_to_sign']);
  });

  it('only staff verify a deposit', () => {
    expect(transition(depositMachine, 'proof_received', 'staff_verified', { rejections: 0 }, 'customer')).toMatchObject({
      ok: false,
      reason: 'actor_not_allowed',
    });
    expect(transition(depositMachine, 'proof_received', 'staff_verified', { rejections: 0 }, 'staff')).toMatchObject({
      ok: true,
      to: 'verified',
    });
  });

  it('D6: a rejection returns to required, resumes the clock and gives the reason', () => {
    const r = transition(depositMachine, 'proof_received', 'staff_rejected', { rejections: 0 }, 'staff');
    expect(r).toMatchObject({ ok: true, to: 'required', effects: ['resume_hold', 'send_rejection_reason'] });
  });

  it('D7: the third rejection hands the conversation to staff', () => {
    const r = transition(depositMachine, 'proof_received', 'staff_rejected', { rejections: 2 }, 'staff');
    expect(r).toMatchObject({ ok: true, to: 'required' });
    if (r.ok) expect(r.effects).toContain('hand_to_staff');
  });

  it('a cancelled appointment with a verified deposit waits for staff to settle it', () => {
    const r = transition(depositMachine, 'verified', 'appointment_cancelled', { rejections: 0 }, 'system');
    expect(r).toMatchObject({ ok: true, to: 'to_settle', effects: ['open_settlement_card'] });
  });
});
