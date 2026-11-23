import type { Appointment, Payment } from '../../generated/prisma/client.js';
import { kindOf } from '../conversations/appointment-kind.rules.js';
import type { LedgerAppointment, LedgerPayment } from './balance.rules.js';

export type SiblingAppointment = Pick<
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
  a: SiblingAppointment,
): LedgerAppointment => ({
  id: a.id,
  kind: kindOf(a),
  status: a.status,
  startTime: a.startTime.toISOString(),
  finalPrice: a.finalPrice && a.finalPrice > 0 ? a.finalPrice : null,
  chargeWaived: a.chargeWaived,
});

export const toLedgerPayment = (
  p: Pick<
    Payment,
    | 'id'
    | 'appointmentId'
    | 'kind'
    | 'method'
    | 'amount'
    | 'status'
    | 'receivedAt'
  >,
): LedgerPayment => ({
  id: p.id,
  appointmentId: p.appointmentId,
  kind: p.kind,
  method: p.method,
  amount: p.amount,
  status: p.status,
  receivedAt: p.receivedAt?.toISOString() ?? null,
});
