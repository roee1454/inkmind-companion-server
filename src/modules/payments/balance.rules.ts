import type {
  AppointmentKind,
  AppointmentStatus,
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/enums.js';

import { billedTotal, verifiedTotals } from './revenue.rules.js';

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
  const billed = billedTotal(appointments);
  const { paid, refunded } = verifiedTotals(payments);
  const net = paid - refunded;
  return {
    billed,
    paid,
    refunded,
    due: Math.max(billed - net, 0),
    credit: Math.max(net - billed, 0),
  };
}
