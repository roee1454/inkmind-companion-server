import { describe, expect, it } from 'vitest';
import { transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { OPEN_PARKED_STATES, parkedQuestionMachine } from './machine.rules.js';

describe('parkedQuestionMachine (BC-087)', () => {
  const t = (from: Parameters<typeof transition<string, string, object, string>>[1], event: string, actor: 'staff' | 'timer' | 'system' | 'customer') =>
    transition(parkedQuestionMachine, from as never, event as never, {}, actor);

  it('reaches every state', () => {
    expect(unreachableStates(parkedQuestionMachine)).toEqual([]);
  });

  it('reminds staff, then escalates, and never expires', () => {
    expect(t('open', 'reminder_due', 'timer')).toMatchObject({ ok: true, to: 'reminded', effects: ['remind_parked'] });
    expect(t('reminded', 'escalate_due', 'timer')).toMatchObject({ ok: true, to: 'escalated', effects: ['escalate_parked'] });
    expect(t('escalated', 'escalate_due', 'timer')).toMatchObject({ ok: false });
    expect(parkedQuestionMachine.states).not.toContain('expired');
  });

  it('counts a question asked again in every waiting state, without moving it', () => {
    for (const s of OPEN_PARKED_STATES) expect(t(s, 'asked_again', 'system')).toMatchObject({ ok: true, to: s, effects: ['notify_asked_again'] });
  });

  it('only staff answer or resolve it, from any waiting state; a dropped draft cancels it', () => {
    for (const s of OPEN_PARKED_STATES) {
      expect(t(s, 'staff_answered', 'staff')).toMatchObject({ ok: true, to: 'answered' });
      expect(t(s, 'staff_resolved', 'staff')).toMatchObject({ ok: true, to: 'resolved' });
      expect(t(s, 'draft_discarded', 'system')).toMatchObject({ ok: true, to: 'cancelled' });
      expect(t(s, 'staff_answered', 'customer')).toMatchObject({ ok: false, reason: 'actor_not_allowed' });
    }
  });

  it('an ended question does not move', () => {
    for (const s of ['answered', 'resolved', 'cancelled']) expect(t(s, 'staff_answered', 'staff')).toMatchObject({ ok: false, reason: 'final_state' });
  });
});
