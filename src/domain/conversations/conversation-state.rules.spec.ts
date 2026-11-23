import {
  canTransition,
  toConversationState,
  TRANSITIONS,
} from './conversation-state.rules.js';
import type { ConversationState } from '../../generated/prisma/enums.js';

describe('TRANSITIONS table', () => {
  it('covers every conversation state', () => {
    const states: ConversationState[] = [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'WAITLIST',
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_PAYMENT',
      'AWAIT_FINAL_CONFIRMATION',
      'AWAITING_APPOINTMENT',
      'PROJECT_IN_PROGRESS',
      'AWAIT_NPS_SCORE',
      'COMPLETED',
    ];
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...states].sort());
  });

  it('moves between sessions of a project in progress and out of it only where the table allows', () => {
    expect(TRANSITIONS.AWAITING_APPOINTMENT).toContain('PROJECT_IN_PROGRESS');
    expect([...TRANSITIONS.PROJECT_IN_PROGRESS].sort()).toEqual([
      'AWAITING_APPOINTMENT',
      'AWAIT_NPS_SCORE',
      'COLLECTING_INFO',
      'COMPLETED',
      'NEW',
      'WANTS_TO_BOOK',
    ]);
    expect(TRANSITIONS.COMPLETED).toContain('AWAIT_NPS_SCORE');
    // Nothing in the middle of a booking lands between sessions; only a finished appointment does.
    for (const [from, targets] of Object.entries(TRANSITIONS)) {
      if (from !== 'AWAITING_APPOINTMENT')
        expect(targets).not.toContain('PROJECT_IN_PROGRESS');
    }
  });

  it('every target state is itself a valid state (no dead ends into typos)', () => {
    const valid = new Set(Object.keys(TRANSITIONS));
    for (const targets of Object.values(TRANSITIONS)) {
      for (const t of targets) expect(valid.has(t)).toBe(true);
    }
  });
});

describe('canTransition', () => {
  it('rejects the funnel corruptions the machine exists to stop', () => {
    expect(canTransition('COMPLETED', 'AWAIT_PAYMENT', 'bot')).toBe(false);
    expect(canTransition('NEW', 'AWAIT_FINAL_CONFIRMATION', 'bot')).toBe(false);
    expect(canTransition('AWAIT_NPS_SCORE', 'COLLECTING_INFO', 'bot')).toBe(
      false,
    );
    expect(
      canTransition('COLLECTING_INFO', 'AWAITING_APPOINTMENT', 'bot'),
    ).toBe(false);
  });

  it('treats a move to the same state as legal', () => {
    expect(canTransition('AWAIT_PAYMENT', 'AWAIT_PAYMENT', 'staff')).toBe(true);
  });

  it('lets staff, and only staff, override into the reopenable states', () => {
    expect(
      canTransition('AWAITING_APPOINTMENT', 'AWAIT_PAYMENT', 'staff'),
    ).toBe(true);
    expect(canTransition('AWAITING_APPOINTMENT', 'AWAIT_PAYMENT', 'bot')).toBe(
      false,
    );
    expect(canTransition('COMPLETED', 'AWAIT_NPS_SCORE', 'staff')).toBe(true);
    expect(canTransition('NEW', 'COMPLETED', 'staff')).toBe(true);
    expect(canTransition('NEW', 'AWAIT_FINAL_CONFIRMATION', 'staff')).toBe(
      false,
    );
  });
});

describe('toConversationState', () => {
  it('treats an unknown stored state as NEW (matches the agent fallback)', () => {
    expect(toConversationState('garbage_state')).toBe('NEW');
    expect(toConversationState(undefined)).toBe('NEW');
    expect(toConversationState('AWAIT_PAYMENT')).toBe('AWAIT_PAYMENT');
  });
});
