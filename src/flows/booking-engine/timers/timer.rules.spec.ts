import { describe, expect, it } from 'vitest';
import { holdDeadline, pausedIntervals, quietTimerDue, timerJobId, timersFor, type TimerContext } from './timer.rules.js';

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
    parkedQuestionReminderHours: 2,
    parkedQuestionEscalateHours: 6,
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

  it('A10, A27: a confirmed appointment gets reminders 3 days and 1 day before at 10:00, a check half an hour after its start and two hours after its end', () => {
    const start = new Date(2027, 0, 20, 15, 0);
    const timers = timersFor(step('appointments', 'held', 'confirmed'), {
      ...ctx,
      now: new Date(2027, 0, 10, 12, 0),
      appointment: { createdAt: now, startTime: start, durationMinutes: 60 },
    });
    expect(timers.map((x) => [x.event, x.at])).toEqual([
      ['reminder_due', new Date(2027, 0, 17, 10, 0)],
      ['reminder_due', new Date(2027, 0, 19, 10, 0)],
      ['arrival_due', new Date(2027, 0, 20, 15, 30)],
      ['end_passed', new Date(2027, 0, 20, 18, 0)],
    ]);
  });

  it('A11: an appointment tomorrow gets no 3-day reminder', () => {
    const timers = timersFor(step('appointments', 'held', 'confirmed'), {
      ...ctx,
      now: new Date(2027, 0, 19, 8, 0),
      appointment: { createdAt: now, startTime: new Date(2027, 0, 20, 15, 0), durationMinutes: 60 },
    });
    expect(timers.filter((x) => x.event === 'reminder_due').map((x) => x.at)).toEqual([new Date(2027, 0, 19, 10, 0)]);
  });

  it('a completed session: a review check after 3 days and the next session at the end of healing; a consultation: nothing (A22-A24)', () => {
    const start = new Date(2027, 0, 3, 12, 0);
    const done = new Date(2027, 0, 3, 16, 0);
    const timers = timersFor(step('appointments', 'confirmed', 'completed'), {
      ...ctx,
      healingPeriodDays: 21,
      appointment: { createdAt: now, startTime: start, durationMinutes: 180, kind: 'session', completedAt: done },
    });
    expect(timers.map((x) => [x.event, x.at])).toEqual([
      ['review_due', new Date(done.getTime() + 72 * H)],
      ['next_session_due', new Date(start.getTime() + 21 * 24 * H)],
    ]);
    const consultation = timersFor(step('appointments', 'confirmed', 'completed'), {
      ...ctx,
      healingPeriodDays: 21,
      appointment: { createdAt: now, startTime: start, durationMinutes: 60, kind: 'consultation', completedAt: done },
    });
    expect(consultation).toEqual([]);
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

  it('BC-087: a parked question reminds staff in bot hours, then escalates; it never expires', () => {
    const created = timersFor(step('parked_questions', 'open', 'open', 'created'), ctx);
    expect(created.map((x) => [x.event, x.at])).toEqual([['reminder_due', new Date(now.getTime() + 2 * H)]]);
    const reminded = timersFor(step('parked_questions', 'open', 'reminded', 'reminder_due'), ctx);
    expect(reminded.map((x) => [x.event, x.at])).toEqual([['escalate_due', new Date(now.getTime() + 4 * H)]]);
    expect(timersFor(step('parked_questions', 'reminded', 'escalated', 'escalate_due'), ctx)).toEqual([]);
    expect(timersFor(step('parked_questions', 'open', 'open', 'asked_again'), ctx)).toEqual([]);
  });

  it('a customer who wrote pushes the quiet timer', () => {
    const job = { scheduledAt: now.toISOString(), at: new Date(now.getTime() + 24 * H).toISOString() };
    expect(quietTimerDue(job, null)).toEqual(new Date(job.at));
    expect(quietTimerDue(job, new Date(now.getTime() + 5 * H))).toEqual(new Date(now.getTime() + 29 * H));
  });
});

describe('timerJobId', () => {
  it('has no colon, which BullMQ refuses in a custom job id', () => {
    const id = timerJobId({ entity: 'booking_requests', id: 'abc', event: 'hold_expired', version: 3, at: '2026-12-14T18:00:00.000Z' });
    expect(id).not.toContain(':');
    expect(id).toBe('booking_requests-abc-hold_expired-3-1797271200000');
  });
});

describe('the end of a waitlist entry (W10, BC-105)', () => {
  const expiry = (extra: Partial<TimerContext>) => timersFor(step('waitlist', '', 'waiting', 'created'), { ...ctx, waitlistCreatedAt: now, ...extra }).map((x) => [x.event, (x.at.getTime() - now.getTime()) / H]);
  it('is the expiry days, or the wanted time when that is sooner', () => {
    expect(expiry({ waitlistWantedStart: new Date(now.getTime() + 100 * H) })).toEqual([['expiry_due', 100]]);
    expect(expiry({ waitlistWantedStart: new Date(now.getTime() + 2000 * H) })).toEqual([['expiry_due', 720]]);
    expect(expiry({ waitlistWantedStart: new Date(now.getTime() + 2000 * H), waitlistHasAppointment: true })).toEqual([['expiry_due', 2000]]);
  });
});
