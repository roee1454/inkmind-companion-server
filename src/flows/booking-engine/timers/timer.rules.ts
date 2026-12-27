import { addBotMinutes, type BotSchedule } from '../../../domain/settings/bot/bot-hours.rules.js';

// Which timers a move starts (docs/bot-spec: hold, reminders, quiet customer, waits for staff, waitlist
// offers). A timer carries the state and version it was set for; when it fires on anything else it is
// stale and does nothing, so no timer ever needs cancelling.

export type TimerEntity = 'booking_requests' | 'appointments' | 'deposits' | 'waitlist' | 'conversations' | 'parked_questions';

export interface TimerSpec {
  entity: TimerEntity;
  id: string;
  event: string;
  /** The state the timer is for; when the target has already left it, no timer is set. */
  state: string;
  at: Date;
}

export interface TimerJob {
  entity: TimerEntity;
  id: string;
  event: string;
  /** The machine state and version when the timer was set. */
  state: string;
  version: number;
  scheduledAt: string;
  at: string;
}

// BullMQ refuses a custom job id with ':' in it.
export const timerJobId = (j: Pick<TimerJob, 'entity' | 'id' | 'event' | 'version' | 'at'>) =>
  `${j.entity}-${j.id}-${j.event}-${j.version}-${new Date(j.at).getTime()}`;

export interface TimerSettings {
  holdHours: number;
  holdReminderHours: number[];
  requestNudgeHours: number;
  requestAbandonHours: number;
  waitlistOfferMinutes: number;
  waitlistExpiryDays: number;
  staffIdleReminderHours: number;
  proofReviewReminderHours: number;
  parkedQuestionReminderHours: number;
  parkedQuestionEscalateHours: number;
}

export interface StepForTimers {
  entity: string;
  id: string;
  event: string;
  from: string;
  to: string;
  effects: readonly string[];
}

export interface TimerContext {
  now: Date;
  settings: TimerSettings;
  schedule: BotSchedule;
  /** For appointment steps: the appointment. */
  appointment?: { startTime: Date; durationMinutes: number | null; createdAt: Date; kind?: string; completedAt?: Date | null };
  /** The studio's healing period: the next session of a project is offered when it ends (A24). */
  healingPeriodDays?: number;
  /** For a `resume_hold` effect: the appointment whose hold resumes, and its new deadline. */
  resumedHold?: { appointmentId: string; deadline: Date };
  /** For a move to paused. */
  pausedUntil?: Date | null;
  /** For a waitlist entry: whether it waits for an earlier slot of an appointment it holds. */
  waitlistHasAppointment?: boolean;
  /** For a waitlist entry with an appointment: the slot it waits for; once it passes, the entry ends. */
  waitlistWantedStart?: Date | null;
  /** When the waitlist entry joined: an entry without an appointment ends a set number of days later. */
  waitlistCreatedAt?: Date;
}

const H = 3_600_000;
const REMINDER_DAYS_BEFORE = [3, 1];
const REMINDER_HOUR = 10;
/** BC-188: this long after the start, with no word from the customer, staff are asked whether they came. */
const ARRIVAL_GRACE_MINUTES = 30;
/** A27: staff are told two hours after the end that the appointment was not marked (docs/bot-spec/02). */
const END_GRACE_HOURS = 2;

/** The times of a confirmed appointment's timers, from its start: what they are now, after any edit. */
export function confirmedTimes(a: { startTime: Date; durationMinutes: number | null }): { reminder_due: Date[]; arrival_due: Date[]; end_passed: Date[] } {
  const reminders = REMINDER_DAYS_BEFORE.map((days) => {
    const reminder = new Date(a.startTime);
    reminder.setDate(reminder.getDate() - days);
    reminder.setHours(REMINDER_HOUR, 0, 0, 0);
    return reminder;
  });
  return {
    reminder_due: reminders,
    arrival_due: [new Date(a.startTime.getTime() + ARRIVAL_GRACE_MINUTES * 60_000)],
    end_passed: [new Date(a.startTime.getTime() + (a.durationMinutes ?? 120) * 60_000 + END_GRACE_HOURS * H)],
  };
}

/** A confirmed appointment's timer set for a start that has since moved (staff edited it in the app). */
export function outdatedTimer(job: { event: string; at: string }, a: { startTime: Date; durationMinutes: number | null }): boolean {
  if (job.event !== 'reminder_due' && job.event !== 'arrival_due' && job.event !== 'end_passed') return false;
  const at = new Date(job.at).getTime();
  return !confirmedTimes(a)[job.event].some((d) => d.getTime() === at);
}
/** A23: the review request, this many days after the session that completed its project. */
const REVIEW_AFTER_DAYS = 3;
/** The engine's own timers on a completed appointment; the machine has no move for them, they only speak. */
export const AFTER_COMPLETION_EVENTS: readonly string[] = ['review_due', 'next_session_due'];
const CUSTOMER_WAIT = ['choosing_kind', 'choosing_artist', 'collecting_details', 'choosing_slot', 'confirming_slot'];

export function timersFor(step: StepForTimers, ctx: TimerContext): TimerSpec[] {
  const { now, settings: s, schedule } = ctx;
  const t = (event: string, at: Date): TimerSpec => ({ entity: step.entity as TimerEntity, id: step.id, event, state: step.to, at });
  const inBotHours = (hours: number) => addBotMinutes(now, hours * 60, schedule);
  const out: TimerSpec[] = [];
  // B-33: a reopened, resumed or next-session request starts its wait like a new one, or it never ends and blocks every new one.
  const entered = step.from !== step.to || ['created', 'reopened', 'resumed', 'next_session'].includes(step.event);

  if (ctx.resumedHold) out.push({ entity: 'appointments', id: ctx.resumedHold.appointmentId, event: 'hold_timer_due', state: 'held', at: ctx.resumedHold.deadline });

  switch (step.entity) {
    case 'appointments': {
      const a = ctx.appointment;
      if (!a) break;
      if (step.event === 'created' && step.to === 'held') {
        for (const h of s.holdReminderHours) out.push(t('hold_reminder_due', new Date(a.createdAt.getTime() + h * H)));
        out.push(t('hold_timer_due', new Date(a.createdAt.getTime() + s.holdHours * H)));
      }
      // A22-A25: after a session, a review request (if it completed the project) or the next session at
      // the end of healing (if not); which one is decided when it fires. Nothing after a consultation.
      // Both times come from the row, so a second completion notice sets the same timers again.
      if (entered && step.to === 'completed' && a.kind === 'session') {
        const done = a.completedAt ?? now;
        out.push(t('review_due', new Date(done.getTime() + REVIEW_AFTER_DAYS * 24 * H)));
        if (ctx.healingPeriodDays) out.push(t('next_session_due', new Date(a.startTime.getTime() + ctx.healingPeriodDays * 24 * H)));
      }
      if (entered && step.to === 'confirmed') {
        // A10, A11: three days and one day before, at 10:00 studio time; a reminder already past is not set.
        const times = confirmedTimes(a);
        for (const reminder of times.reminder_due) if (reminder > now) out.push(t('reminder_due', reminder));
        // An edit after the hour does not ask again.
        if (times.arrival_due[0]! > now) out.push(t('arrival_due', times.arrival_due[0]!));
        out.push(t('end_passed', times.end_passed[0]!));
      }
      break;
    }
    case 'booking_requests':
      if (entered && CUSTOMER_WAIT.includes(step.to)) {
        out.push(t('nudge_due', new Date(now.getTime() + s.requestNudgeHours * H)));
        out.push(t('abandon_due', new Date(now.getTime() + s.requestAbandonHours * H)));
      }
      if (step.to === 'awaiting_estimate' && (entered || step.event === 'estimate_reminder_due'))
        out.push(t('estimate_reminder_due', inBotHours(s.staffIdleReminderHours)));
      if (step.to === 'awaiting_staff' && (entered || step.event === 'staff_reminder_due'))
        out.push(t('staff_reminder_due', inBotHours(s.staffIdleReminderHours)));
      break;
    case 'deposits':
      if (step.to === 'proof_received' && (entered || step.event === 'review_timer_due'))
        out.push(t('review_timer_due', inBotHours(s.proofReviewReminderHours)));
      break;
    case 'waitlist':
      if (entered && step.to === 'offered') out.push(t('offer_timer_due', addBotMinutes(now, s.waitlistOfferMinutes, schedule)));
      // Set on joining, and again on each return to waiting: a timer set in another state would be stale.
      if (step.to === 'waiting' && (step.event === 'created' || step.from === 'offered')) {
        // Nobody waits past the time they asked for.
        const expiry = ctx.waitlistHasAppointment ? null : (ctx.waitlistCreatedAt ?? now).getTime() + s.waitlistExpiryDays * 24 * H;
        const ends = [expiry, ctx.waitlistWantedStart?.getTime() ?? null].filter((at) => at !== null);
        if (ends.length) out.push(t('expiry_due', new Date(Math.min(...ends))));
      }
      break;
    case 'conversations':
      if (entered && step.to === 'staff') out.push(t('staff_idle_due', inBotHours(s.staffIdleReminderHours)));
      // A new pause, or a changed time, sets its own timer; the old one goes stale (`outdated`).
      if (step.event === 'paused' && step.to === 'paused' && ctx.pausedUntil) out.push(t('pause_ended', ctx.pausedUntil));
      break;
    case 'parked_questions':
      // BC-087: no expiry; staff are reminded, then everyone is told, counted in the bot's hours from the question.
      if (step.event === 'created' && step.to === 'open') out.push(t('reminder_due', inBotHours(s.parkedQuestionReminderHours)));
      if (step.event === 'reminder_due' && step.to === 'reminded')
        out.push(t('escalate_due', inBotHours(s.parkedQuestionEscalateHours - s.parkedQuestionReminderHours)));
      break;
  }
  return out;
}

/** Intervals spent in one of `paused` states, from a chronological list of moves. An open one has no end. */
export function pausedIntervals(moves: { to: string; at: Date }[], paused: string[]): { start: Date; end: Date | null }[] {
  const out: { start: Date; end: Date | null }[] = [];
  let open: Date | null = null;
  for (const m of moves) {
    if (paused.includes(m.to) && open === null) open = m.at;
    else if (!paused.includes(m.to) && open !== null) {
      out.push({ start: open, end: m.at });
      open = null;
    }
  }
  if (open !== null) out.push({ start: open, end: null });
  return out;
}

/** The hold's deadline: its hours from creation plus every pause; null while a pause is open (the clock is stopped). */
export function holdDeadline(createdAt: Date, holdHours: number, pauses: { start: Date; end: Date | null }[]): Date | null {
  if (pauses.some((p) => p.end === null)) return null;
  const paused = pauses.reduce((sum, p) => sum + ((p.end as Date).getTime() - p.start.getTime()), 0);
  return new Date(createdAt.getTime() + holdHours * H + paused);
}

/**
 * A quiet-customer timer counts from the customer's last message: when they wrote after it was set,
 * it is pushed to the same delay after that message instead of firing.
 */
export function quietTimerDue(job: Pick<TimerJob, 'scheduledAt' | 'at'>, lastCustomerAt: Date | null): Date {
  const set = new Date(job.scheduledAt);
  const at = new Date(job.at);
  if (!lastCustomerAt || lastCustomerAt <= set) return at;
  return new Date(lastCustomerAt.getTime() + (at.getTime() - set.getTime()));
}
