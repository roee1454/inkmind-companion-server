import type {
  AppointmentKind,
  AppointmentStatus,
  CancelledBy,
} from '../../generated/prisma/enums.js';
import type { StatusActor } from '../../platform/history/attribution.js';

/**
 * Pure rules for appointments: who may move a status where and what a status change stamps.
 * Ported from `pb_hooks/lib/appointment-lifecycle.js`, `pb_hooks/lib/projects.js`,
 * `pb_hooks/lib/payments.js` and `calendar/utils/appointment-transitions.ts`.
 */

const CANCELLED_BY_ACTOR: Record<StatusActor, CancelledBy> = {
  customer: 'customer',
  bot: 'customer',
  staff: 'studio',
  system: 'system',
};

/**
 * Status changes staff may make by hand in the calendar. Everything is allowed except moves that
 * rewrite history: a finished appointment can't be cancelled or turned back into a hold (that's a
 * refund or a new booking), and a cancelled one can't be marked as having happened.
 */
export const MANUAL_APPOINTMENT_TRANSITIONS: Record<
  AppointmentStatus,
  AppointmentStatus[]
> = {
  pending: ['confirmed', 'cancelled', 'completed', 'no_show'],
  confirmed: ['pending', 'completed', 'no_show', 'cancelled'],
  completed: ['confirmed', 'no_show'],
  no_show: ['confirmed', 'completed', 'cancelled'],
  cancelled: ['pending', 'confirmed'],
};

export function canChangeAppointmentStatus(
  from: AppointmentStatus,
  to: AppointmentStatus,
): boolean {
  return from === to || MANUAL_APPOINTMENT_TRANSITIONS[from].includes(to);
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: 'ממתין',
  confirmed: 'אושר',
  cancelled: 'בוטל',
  completed: 'הושלם',
  no_show: 'לא הגיע',
};

const BILLABLE_KINDS: AppointmentKind[] = ['session', 'touch_up'];

/**
 * A session or touch-up moves to `completed` only together with what it cost: a final price, or an
 * explicit "no charge". Consultations may complete without one.
 */
export function completionNeedsPrice(input: {
  to: AppointmentStatus;
  kind: AppointmentKind;
  finalPrice: number | null;
  chargeWaived: boolean;
}): boolean {
  if (input.to !== 'completed') return false;
  if (!BILLABLE_KINDS.includes(input.kind)) return false;
  return !((input.finalPrice ?? 0) > 0 || input.chargeWaived);
}

export interface StatusStampState {
  confirmedAt: Date | null;
  cancelledBy: CancelledBy | null;
}

/**
 * The dates a status change implies. `from` is null for a new appointment. `cancelledBy` overrides
 * the default derived from the actor, e.g. staff confirming a cancellation the customer asked for.
 */
export function statusStamps(input: {
  from: AppointmentStatus | null;
  to: AppointmentStatus;
  actor: StatusActor;
  now: Date;
  current: StatusStampState;
  cancelledBy?: CancelledBy;
}): {
  statusChangedAt?: Date;
  confirmedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date | null;
  cancelledBy?: CancelledBy | null;
} {
  const { from, to, actor, now, current } = input;
  if (from === to) return {};
  const stamps: ReturnType<typeof statusStamps> = { statusChangedAt: now };
  if (to === 'confirmed' && !current.confirmedAt) stamps.confirmedAt = now;
  if (to === 'completed') stamps.completedAt = now;
  if (to === 'cancelled') {
    stamps.cancelledAt = now;
    stamps.cancelledBy =
      input.cancelledBy ?? current.cancelledBy ?? CANCELLED_BY_ACTOR[actor];
  } else if (from === 'cancelled') {
    // Reinstated: the cancellation facts no longer describe the appointment.
    stamps.cancelledAt = null;
    stamps.cancelledBy = null;
  }
  return stamps;
}

const HOLDS_SLOT: ReadonlySet<AppointmentStatus> = new Set(['pending', 'confirmed']);

/** The slot an appointment holds, as far as the waitlist cares. */
interface HeldSlot {
  status: AppointmentStatus;
  staffId: string | null;
  startTime: Date;
  durationMinutes: number | null;
}

/**
 * Whether an edit to an appointment that still stands left the slot it held free again (docs/bot-spec/05,
 * "שינוי מועד"): another artist, or a time that shares no minute with the old one. A shift that still covers
 * part of the old slot frees nothing that a booking of that length could take.
 */
export function vacatesSlot(before: HeldSlot, after: HeldSlot): boolean {
  if (!HOLDS_SLOT.has(before.status) || !HOLDS_SLOT.has(after.status)) return false;
  if (before.staffId !== after.staffId) return true;
  const end = (a: HeldSlot) => a.startTime.getTime() + (a.durationMinutes || 120) * 60_000;
  return after.startTime.getTime() >= end(before) || end(after) <= before.startTime.getTime();
}

/** Whether a moved start time is a reschedule worth logging. */
export const isReschedule = (before: Date, after: Date): boolean =>
  before.getTime() !== after.getTime();
