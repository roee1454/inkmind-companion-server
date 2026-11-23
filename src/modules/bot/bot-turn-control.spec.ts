import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotTurnControl, QUIET_TIME_MS } from './bot-turn-control.js';

describe('BotTurnControl', () => {
  let control: BotTurnControl;

  beforeEach(() => {
    vi.useFakeTimers();
    control = new BotTurnControl();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the turn only after the customer stopped writing for the quiet time', () => {
    const start = vi.fn();
    control.scheduleAfterInbound('c', start);
    vi.advanceTimersByTime(QUIET_TIME_MS - 1);
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('reads a burst of messages as one: every message restarts the quiet time', () => {
    const start = vi.fn();
    control.scheduleAfterInbound('c', start);
    vi.advanceTimersByTime(4_000);
    control.scheduleAfterInbound('c', start);
    vi.advanceTimersByTime(7_000);
    control.scheduleAfterInbound('c', start);
    vi.advanceTimersByTime(QUIET_TIME_MS - 1);
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('keeps conversations apart', () => {
    const a = vi.fn();
    const b = vi.fn();
    control.scheduleAfterInbound('a', a);
    control.scheduleAfterInbound('b', b);
    control.cancel('a');
    vi.advanceTimersByTime(QUIET_TIME_MS);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('starts the pending turn at once, and only once', () => {
    const start = vi.fn();
    control.scheduleAfterInbound('c', start);
    control.startPendingNow('c');
    expect(start).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(QUIET_TIME_MS);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('aborts a running turn when the customer writes again', () => {
    const controller = control.begin('c');
    control.scheduleAfterInbound('c', vi.fn());
    expect(controller.signal.aborted).toBe(true);
  });

  it('cancels both the pending turn and the running one when staff take over', () => {
    const start = vi.fn();
    control.scheduleAfterInbound('c', start);
    const controller = control.begin('c');
    expect(control.cancel('c')).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    vi.advanceTimersByTime(QUIET_TIME_MS);
    expect(start).not.toHaveBeenCalled();
  });

  it('reports that nothing was running when only a timer was cancelled', () => {
    control.scheduleAfterInbound('c', vi.fn());
    expect(control.cancel('c')).toBe(false);
    expect(control.cancel('unknown')).toBe(false);
  });

  it('does not drop a newer turn when an older one finishes', () => {
    const older = control.begin('c');
    const newer = control.begin('c');
    control.end('c', older);
    expect(control.cancel('c')).toBe(true);
    expect(newer.signal.aborted).toBe(true);
  });
});
