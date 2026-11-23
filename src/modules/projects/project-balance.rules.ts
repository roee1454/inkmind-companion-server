import type {
  Appointment,
  Payment,
} from '../../generated/prisma/client.js';
import type {
  AppointmentKind,
  AppointmentStatus,
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/enums.js';
import { kindOf } from '../../common/appointments/appointment-kind.rules.js';

export interface LedgerPayment {
  id: string;
  appointmentId: string | null;
  kind: PaymentKind;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  receivedAt: string | null;
}

export interface LedgerAppointment {
  id: string;
  kind: AppointmentKind;
  status: AppointmentStatus;
  startTime: string;
  finalPrice: number | null;
  chargeWaived: boolean;
}

export interface ProjectBalance {
  /** Final prices of the project's completed, charged sessions. */
  billed: number;
  /** Verified deposits and payments. */
  paid: number;
  refunded: number;
  /** Still owed by the customer (never negative). */
  due: number;
  /** Paid beyond what has been billed so far, typically a deposit for a session still ahead. */
  credit: number;
}

export type SiblingAppointmentRef = Pick<
  Appointment,
  | 'id'
  | 'projectId'
  | 'kind'
  | 'type'
  | 'status'
  | 'startTime'
  | 'finalPrice'
  | 'chargeWaived'
>;

export const toLedgerAppointment = (
  a: SiblingAppointmentRef,
): LedgerAppointment => ({
  id: a.id,
  kind: kindOf(a),
  status: a.status,
  startTime: typeof a.startTime === 'string' ? a.startTime : a.startTime.toISOString(),
  finalPrice: a.finalPrice && a.finalPrice > 0 ? a.finalPrice : null,
  chargeWaived: a.chargeWaived,
});

export type LedgerPaymentRef = Pick<
  Payment,
  | 'id'
  | 'appointmentId'
  | 'kind'
  | 'method'
  | 'amount'
  | 'status'
  | 'receivedAt'
>;

export const toLedgerPayment = (p: LedgerPaymentRef): LedgerPayment => ({
  id: p.id,
  appointmentId: p.appointmentId,
  kind: p.kind,
  method: p.method,
  amount: p.amount,
  status: p.status,
  receivedAt:
    typeof p.receivedAt === 'string'
      ? p.receivedAt
      : (p.receivedAt?.toISOString() ?? null),
});

const sum = (values: number[]): number =>
  values.reduce((total, value) => total + value, 0);

/**
 * What a project stands at: the final prices of its completed sessions against the money received.
 * Only verified payments count (a receipt still awaiting verification, a rejected or a voided one
 * doesn't). A deposit paid for a session that hasn't happened yet shows up as credit, not as a
 * negative amount due.
 */
export function computeProjectBalance(
  appointments: LedgerAppointment[],
  payments: LedgerPayment[],
): ProjectBalance {
  const billed = sum(
    appointments
      .filter((a) => a.status === 'completed' && !a.chargeWaived)
      .map((a) => a.finalPrice ?? 0),
  );
  const verified = payments.filter((p) => p.status === 'verified');
  const paid = sum(
    verified.filter((p) => p.kind !== 'refund').map((p) => p.amount),
  );
  const refunded = sum(
    verified.filter((p) => p.kind === 'refund').map((p) => p.amount),
  );
  const net = paid - refunded;
  return {
    billed,
    paid,
    refunded,
    due: Math.max(billed - net, 0),
    credit: Math.max(net - billed, 0),
  };
}
