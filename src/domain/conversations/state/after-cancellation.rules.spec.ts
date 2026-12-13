import { describe, expect, it } from 'vitest';
import {
  stateAfterCancellation,
  stateAfterStaffCancellation,
} from './after-cancellation.rules.js';
import { canTransition } from './state.rules.js';

describe('stateAfterCancellation', () => {
  it('sends a flow whose own hold was cancelled back to collecting details', () => {
    for (const state of [
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_PAYMENT',
      'AWAIT_FINAL_CONFIRMATION',
    ] as const) {
      expect(
        stateAfterCancellation({
          state,
          cancelled: 'pending',
          otherUpcoming: 0,
          otherPending: 0,
          projectInProgress: false,
        }),
      ).toBe('COLLECTING_INFO');
    }
  });

  it('leaves a booking flow alone when a different, confirmed appointment is cancelled', () => {
    expect(
      stateAfterCancellation({
        state: 'AWAIT_PAYMENT',
        cancelled: 'confirmed',
        otherUpcoming: 1,
        otherPending: 0,
        projectInProgress: false,
      }),
    ).toBeNull();
    expect(
      stateAfterCancellation({
        state: 'AWAIT_PRICE_OFFER',
        cancelled: 'confirmed',
        otherUpcoming: 0,
        otherPending: 0,
        projectInProgress: false,
      }),
    ).toBeNull();
  });

  it('closes a conversation waiting for the cancelled appointment only when nothing else is upcoming', () => {
    expect(
      stateAfterCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'confirmed',
        otherUpcoming: 0,
        otherPending: 0,
        projectInProgress: false,
      }),
    ).toBe('COMPLETED');
    expect(
      stateAfterCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'confirmed',
        otherUpcoming: 1,
        otherPending: 0,
        projectInProgress: false,
      }),
    ).toBeNull();
    expect(
      stateAfterCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'pending',
        otherUpcoming: 0,
        otherPending: 0,
        projectInProgress: false,
      }),
    ).toBe('COMPLETED');
  });

  it('leaves every other state alone', () => {
    for (const state of [
      'NEW',
      'WANTS_TO_BOOK',
      'COLLECTING_INFO',
      'WAITLIST',
      'AWAIT_NPS_SCORE',
      'COMPLETED',
    ] as const) {
      expect(
        stateAfterCancellation({
          state,
          cancelled: 'pending',
          otherUpcoming: 0,
          otherPending: 0,
          projectInProgress: false,
        }),
      ).toBeNull();
    }
  });

  it('keeps a booking flow when another hold is still pending (a joint booking whose friend dropped out)', () => {
    for (const state of [
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_PAYMENT',
      'AWAIT_FINAL_CONFIRMATION',
    ] as const) {
      expect(
        stateAfterCancellation({
          state,
          cancelled: 'pending',
          otherUpcoming: 1,
          otherPending: 1,
          projectInProgress: false,
        }),
      ).toBeNull();
    }
  });

  it('keeps a piece under way between sessions when its next session is cancelled', () => {
    expect(
      stateAfterCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'confirmed',
        otherUpcoming: 0,
        otherPending: 0,
        projectInProgress: true,
      }),
    ).toBe('PROJECT_IN_PROGRESS');
  });

  it('only ever proposes moves the state machine accepts from the bot', () => {
    for (const state of [
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_PAYMENT',
      'AWAIT_FINAL_CONFIRMATION',
      'AWAITING_APPOINTMENT',
    ] as const) {
      for (const cancelled of ['pending', 'confirmed'] as const) {
        for (const projectInProgress of [false, true]) {
          const to = stateAfterCancellation({
            state,
            cancelled,
            otherUpcoming: 0,
            otherPending: 0,
            projectInProgress,
          });
          if (to) expect(canTransition(state, to, 'bot')).toBe(true);
        }
      }
    }
  });
});

describe('stateAfterStaffCancellation', () => {
  it('reopens booking when the conversation was about the cancelled appointment', () => {
    expect(
      stateAfterStaffCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'confirmed',
        otherUpcoming: 0,
        otherPending: 0,
      }),
    ).toEqual({ state: 'COLLECTING_INFO', reopen: true, status: 'bot_active' });
    expect(
      stateAfterStaffCancellation({
        state: 'AWAIT_HEALTH_NOTICE',
        cancelled: 'pending',
        otherUpcoming: 0,
        otherPending: 0,
      }).state,
    ).toBe('COLLECTING_INFO');
  });

  it('keeps the step of another live booking: a friend’s hold, or an older appointment while a new one is priced', () => {
    expect(
      stateAfterStaffCancellation({
        state: 'AWAIT_HEALTH_NOTICE',
        cancelled: 'pending',
        otherUpcoming: 1,
        otherPending: 1,
      }),
    ).toEqual({
      state: 'AWAIT_HEALTH_NOTICE',
      reopen: false,
      status: 'bot_active',
    });
    expect(
      stateAfterStaffCancellation({
        state: 'AWAIT_PRICE_OFFER',
        cancelled: 'confirmed',
        otherUpcoming: 1,
        otherPending: 1,
      }),
    ).toEqual({
      state: 'AWAIT_PRICE_OFFER',
      reopen: false,
      status: 'staff_handling',
    });
    expect(
      stateAfterStaffCancellation({
        state: 'AWAITING_APPOINTMENT',
        cancelled: 'confirmed',
        otherUpcoming: 1,
        otherPending: 0,
      }).reopen,
    ).toBe(false);
  });
});

describe('canTransition', () => {
  it('follows the table, allows staying put, and lets staff override into the booking steps', () => {
    expect(canTransition('WAITLIST', 'AWAIT_PRICE_OFFER', 'bot')).toBe(true);
    expect(canTransition('AWAIT_PAYMENT', 'AWAIT_PAYMENT', 'bot')).toBe(true);
    expect(canTransition('NEW', 'AWAIT_HEALTH_NOTICE', 'bot')).toBe(false);
    expect(canTransition('NEW', 'AWAIT_HEALTH_NOTICE', 'staff')).toBe(true);
    expect(canTransition('AWAIT_PAYMENT', 'COMPLETED', 'staff')).toBe(false);
  });
});
