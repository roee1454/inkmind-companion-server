import type {
  AppointmentStatus,
  PaymentKind,
  PaymentStatus,
} from '../../generated/prisma/enums.js';

/**
 * What "revenue" means everywhere (ledger balance, analytics, the assistant's summary):
 * - billed: the final prices of completed sessions the studio charges for;
 * - collected: money received, that is verified payments and deposits less verified refunds.
 * An estimate (a quoted price range) is never revenue.
 */
export interface RevenuePayment {
  kind: PaymentKind;
  amount: number;
  status: PaymentStatus;
}

export interface BillableAppointment {
  status: AppointmentStatus;
  finalPrice: number | null;
  chargeWaived: boolean;
}

const sum = (values: number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** Verified money in (deposits and payments) and verified refunds out. */
export function verifiedTotals(payments: RevenuePayment[]): {
  paid: number;
  refunded: number;
} {
  const verified = payments.filter((p) => p.status === 'verified');
  return {
    paid: sum(verified.filter((p) => p.kind !== 'refund').map((p) => p.amount)),
    refunded: sum(
      verified.filter((p) => p.kind === 'refund').map((p) => p.amount),
    ),
  };
}

/** Money received net of refunds. */
export function collectedTotal(payments: RevenuePayment[]): number {
  const { paid, refunded } = verifiedTotals(payments);
  return paid - refunded;
}

/** Final prices of completed sessions that are charged for. */
export function billedTotal(appointments: BillableAppointment[]): number {
  return sum(
    appointments
      .filter((a) => a.status === 'completed' && !a.chargeWaived)
      .map((a) => a.finalPrice ?? 0),
  );
}
