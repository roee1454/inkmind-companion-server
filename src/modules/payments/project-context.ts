import type { Appointment, Payment } from '../../generated/prisma/client.js';
import {
  computeProjectBalance,
  type LedgerAppointment,
  type LedgerPayment,
  type ProjectBalance,
} from './balance.rules.js';
import {
  computeProjectPositions,
  type ProjectPosition,
} from './project-position.rules.js';

export type SiblingAppointment = Pick<
  Appointment,
  | 'id'
  | 'projectId'
  | 'kind'
  | 'status'
  | 'startTime'
  | 'finalPrice'
  | 'chargeWaived'
>;

export const toLedgerAppointment = (
  a: SiblingAppointment,
): LedgerAppointment => ({
  id: a.id,
  kind: a.kind,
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

export interface ProjectContext {
  positions: Map<string, ProjectPosition>;
  balances: Map<string, ProjectBalance>;
  depositPaid: Set<string>;
}

/** Positions, balances and paid deposits for the projects of some appointments. */
export function buildProjectContext(
  siblings: SiblingAppointment[],
  payments: (Pick<
    Payment,
    | 'id'
    | 'appointmentId'
    | 'kind'
    | 'method'
    | 'amount'
    | 'status'
    | 'receivedAt'
  > & { projectId: string })[],
): ProjectContext {
  const positions = computeProjectPositions(
    siblings.map((a) => ({
      id: a.id,
      projectId: a.projectId,
      kind: a.kind,
      status: a.status,
      startTime: a.startTime.toISOString(),
    })),
  );
  const byProject = new Map<
    string,
    { appointments: LedgerAppointment[]; payments: LedgerPayment[] }
  >();
  const bucket = (projectId: string) => {
    const existing = byProject.get(projectId);
    if (existing) return existing;
    const created = { appointments: [], payments: [] };
    byProject.set(projectId, created);
    return created;
  };
  for (const a of siblings)
    if (a.projectId)
      bucket(a.projectId).appointments.push(toLedgerAppointment(a));
  for (const p of payments)
    bucket(p.projectId).payments.push(toLedgerPayment(p));

  const balances = new Map<string, ProjectBalance>();
  for (const [projectId, group] of byProject)
    balances.set(
      projectId,
      computeProjectBalance(group.appointments, group.payments),
    );
  const depositPaid = new Set(
    payments
      .filter((p) => p.kind === 'deposit' && p.status === 'verified')
      .flatMap((p) => (p.appointmentId ? [p.appointmentId] : [])),
  );
  return { positions, balances, depositPaid };
}
