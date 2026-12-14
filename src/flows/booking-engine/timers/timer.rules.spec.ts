import { describe, expect, it } from 'vitest';
import { holdDeadline, pausedIntervals, quietTimerDue, timersFor, type TimerContext } from './timer.rules.js';

const H = 3_600_000;
const now = new Date('2027-01-04T08:00:00Z');
const ctx: TimerContext = {
  now,
  schedule: { mode: 'always_on', hours: [] },
  settings: {
    holdHours: 48,
    holdReminderHours: [12, 20],
    requestNudgeHours: 24,
    requestAbandonHours: 72,
    waitlistOfferMinutes: 120,
    waitlistExpiryDays: 30,
    staffIdleReminderHours: 3,
    proofReviewReminderHours: 4,
  },
};
const step = (entity: string, from: string, to: string, event = 'x') => ({ entity, id: 'e1', event, from, to, effects: [] });

describe('timers', () => {
  it('a new hold gets two reminders and its expiry, in real hours', () => {
    const timers = timersFor(step('appointments', 'held', 'held', 'created'), {
      ...ctx,
      appointment: { createdAt: now, startTime: new Date(now.getTime() + 240 * H), durationMinutes: 120 },
    });
    expect(timers.map((x) => [x.event, (x.at.getTime() - now.getTime()) / H])).toEqual([
      ['hold_reminder_due', 12],
      ['hold_reminder_due', 20],
      ['hold_timer_due', 48],
    ]);
  });

  it('a confirmed appointment gets the day-before reminder and the end', () => {
    const timers = timersFor(step('appointments', 'held', 'confirmed'), {
      ...ctx,
      appointment: { createdAt: now, startTime: new Date(now.getTime() + 72 * H), durationMinutes: 60 },
    });
    expect(timers.map((x) => [x.event, (x.at.getTime() - now.getTime()) / H])).toEqual([
      ['reminder_due', 48],
      ['end_passed', 73],
    ]);
  });

  it('a request waiting for the customer is nudged after 24 h and abandoned after 72 h', () => {
    expect(timersFor(step('booking_requests', 'choosing_kind', 'choosing_artist'), ctx).map((x) => x.event)).toEqual(['nudge_due', 'abandon_due']);
    expect(timersFor(step('booking_requests', 'choosing_slot', 'awaiting_staff'), ctx).map((x) => x.event)).toEqual(['staff_reminder_due']);
  });

  it('a reminder to staff repeats after it fires', () => {
    expect(timersFor(step('deposits', 'proof_received', 'proof_received', 'review_timer_due'), ctx).map((x) => x.event)).toEqual(['review_timer_due']);
    expect(timersFor(step('deposits', 'proof_received', 'proof_received', 'proof_submitted'), ctx)).toEqual([]);
  });

  it('D6: the hold clock stops during a review and continues where it stopped', () => {
    const created = new Date('2027-01-01T00:00:00Z');
    const moves = [
      { to: 'required', at: created },
      { to: 'proof_received', at: new Date(created.getTime() + 10 * H) },
      { to: 'required', at: new Date(created.getTime() + 16 * H) },
    ];
    const pauses = pausedIntervals(moves, ['proof_received']);
    expect(holdDeadline(created, 48, pauses)).toEqual(new Date(created.getTime() + 54 * H));
    expect(holdDeadline(created, 48, pausedIntervals(moves.slice(0, 2), ['proof_received']))).toBeNull();
  });

  it('a customer who wrote pushes the quiet timer', () => {
    const job = { scheduledAt: now.toISOString(), at: new Date(now.getTime() + 24 * H).toISOString() };
    expect(quietTimerDue(job, null)).toEqual(new Date(job.at));
    expect(quietTimerDue(job, new Date(now.getTime() + 5 * H))).toEqual(new Date(now.getTime() + 29 * H));
  });
});
