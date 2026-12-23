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

  it('BC-099: before the form is signed a proof that did not count waits for the form again', () => {
    for (const event of ['staff_rejected', 'staff_marked_unrelated'] as const)
      expect(transition(depositMachine, 'proof_received', event, { rejections: 0, formPending: true }, 'staff')).toMatchObject({ ok: true, to: 'awaiting_form' });
    const third = transition(depositMachine, 'proof_received', 'staff_rejected', { rejections: 2, formPending: true }, 'staff');
    expect(third).toMatchObject({ ok: true, to: 'awaiting_form', effects: expect.arrayContaining(['hand_to_staff']) });
  });

  it('BC-099: a customer never told how to pay is told once their picture is turned down', () => {
    expect(transition(depositMachine, 'proof_received', 'staff_rejected', { rejections: 0, detailsSent: false }, 'staff')).toMatchObject({ to: 'required', effects: expect.arrayContaining(['send_payment_details']) });
    expect(transition(depositMachine, 'proof_received', 'staff_marked_unrelated', { rejections: 0 }, 'staff')).toMatchObject({ to: 'required', effects: expect.arrayContaining(['send_payment_details']) });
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
