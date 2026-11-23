import type {
  AppointmentKind,
  AppointmentStatus,
  AppointmentType,
  CancelledBy,
} from '../../generated/prisma/enums.js';

/**
 * Pure rules for appointments: who may move a status where, what a status change stamps, and how
 * `kind` and the legacy `type` stay in sync. Ported from `pb_hooks/lib/appointment-lifecycle.js`,
 * `pb_hooks/lib/projects.js`, `pb_hooks/lib/payments.js` and `calendar/utils/appointment-transitions.ts`.
 */

/** Who changed an appointment's status, as recorded in `state_transitions`. */
export type StatusActor = 'customer' | 'staff' | 'bot' | 'system';

export interface Attribution {
  actor: StatusActor;
  /** Free-text reason, at most 200 characters. */
  reason: string;
}

export const attribution = (
  actor: StatusActor,
  reason: string,
): Attribution => ({
  actor,
  reason: reason.slice(0, 200),
});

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
  kind: AppointmentKind | null;
  finalPrice: number | null;
  chargeWaived: boolean;
}): boolean {
  if (input.to !== 'completed') return false;
  if (!input.kind || !BILLABLE_KINDS.includes(input.kind)) return false;
  return !((input.finalPrice ?? 0) > 0 || input.chargeWaived);
}

const KIND_BY_TYPE: Record<AppointmentType, AppointmentKind> = {
  sketch: 'consultation',
  tattoo: 'session',
};
const TYPE_BY_KIND: Record<AppointmentKind, AppointmentType> = {
  consultation: 'sketch',
  session: 'tattoo',
  touch_up: 'tattoo',
};

/**
 * `kind` (consultation | session | touch_up) is the new field; the legacy `type` (sketch | tattoo)
 * is still read in places, so whichever one the writer changed wins and the other follows.
 * `original` is null for a new appointment.
 */
export function syncKindAndType(
  next: { kind: AppointmentKind | null; type: AppointmentType },
  original: { kind: AppointmentKind | null; type: AppointmentType } | null,
): { kind: AppointmentKind; type: AppointmentType } {
  const kindChanged = !original || next.kind !== original.kind;
  const typeChanged = !original || next.type !== original.type;

  if (next.kind && kindChanged)
    return { kind: next.kind, type: TYPE_BY_KIND[next.kind] };
  if (typeChanged || !next.kind) {
    const derived = KIND_BY_TYPE[next.type];
    // Changing sketch → tattoo on a touch-up must not silently turn it into a regular session.
    const kind =
      derived === 'session' && original?.kind === 'touch_up'
        ? 'touch_up'
        : derived;
    return { kind, type: next.type };
  }
  return { kind: next.kind, type: next.type };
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

/** Whether a moved start time is a reschedule worth logging. */
export const isReschedule = (before: Date, after: Date): boolean =>
  before.getTime() !== after.getTime();
