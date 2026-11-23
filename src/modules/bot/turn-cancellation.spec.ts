import { DebounceScheduler } from '../../platform/common/concurrency/debounce-scheduler.js';
import { BotTurnScheduler } from '../conversation-turns/bot-turn.scheduler.js';
import { TurnCancellation } from './turn-cancellation.js';

const botTurnScheduler: DebounceScheduler = new BotTurnScheduler();
const cancellation = new TurnCancellation(botTurnScheduler);

describe('TurnCancellation.abort (In-flight cancellation)', () => {
  it('returns false when no active turn exists for conversation', () => {
    expect(cancellation.abort('conv-non-existent')).toBe(false);
  });

  it('aborts active controller and removes it from the map', () => {
    const controllers = cancellation.controllers;
    const convId = 'conv-test-123';
    const controller = new AbortController();
    controllers.set(convId, controller);

    expect(controller.signal.aborted).toBe(false);
    const aborted = cancellation.abort(convId);

    expect(aborted).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(controllers.has(convId)).toBe(false);
  });
});

describe('TurnCancellation.cancelPending (Immediate bot cancellation on staff action)', () => {
  it('cancels scheduled debounce timer and aborts in-flight turn', () => {
    const convId = 'conv-cancel-test';
    let scheduledFired = false;
    botTurnScheduler.schedule(convId, 5000, () => {
      scheduledFired = true;
    });

    const controllers = cancellation.controllers;
    const controller = new AbortController();
    controllers.set(convId, controller);

    const aborted = cancellation.cancelPending(convId);

    expect(aborted).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(controllers.has(convId)).toBe(false);
    expect(scheduledFired).toBe(false);
  });

  it('returns false when no active turn was in-flight but still cancels scheduled timer', () => {
    const convId = 'conv-timer-only';
    let scheduledFired = false;
    botTurnScheduler.schedule(convId, 5000, () => {
      scheduledFired = true;
    });

    const aborted = cancellation.cancelPending(convId);
    expect(aborted).toBe(false);
    expect(scheduledFired).toBe(false);
  });
});
