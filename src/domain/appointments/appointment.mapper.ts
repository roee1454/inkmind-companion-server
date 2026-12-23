import type {
  Appointment,
  Customer,
  Payment,
  Staff,
} from '../../generated/prisma/client.js';
import {
  computeProjectBalance,
  type LedgerAppointment,
  type LedgerPayment,
  type ProjectBalance,
} from '../projects/ledger/balance.rules.js';
import {
  computeProjectPositions,
  type ProjectPosition,
} from '../projects/stage/position.rules.js';
import {
  toLedgerAppointment,
  toLedgerPayment,
  type SiblingAppointment,
} from '../projects/ledger/ledger.mapper.js';
import type { AppointmentDto } from './appointments.dto.js';

export type AppointmentRow = Appointment & {
  customer: Customer & { conversation: { id: string } | null };
  staff: Pick<Staff, 'name'> | null;
};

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

export function toAppointmentDto(
  a: AppointmentRow,
  context: ProjectContext,
): AppointmentDto {
  const customer = a.customer;
  // B-28: someone the customer booked for has a declaration and a health record of their own, never the customer's.
  const own = a.participant ? null : customer;
  return {
    id: a.id,
    projectId: a.projectId,
    kind: a.kind,
    projectPosition: context.positions.get(a.id) ?? null,
    projectBalance: context.balances.get(a.projectId) ?? null,
    customerId: a.customerId,
    chatId: customer.conversation?.id ?? null,
    staffId: a.staffId,
    startTime: a.startTime.toISOString(),
    durationMinutes: a.durationMinutes ?? 120,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    leadName: customer.name ?? a.customerNameOverride,
    participant: a.participant,
    leadPhone: customer.phone || a.customerPhoneOverride,
    staffName: a.staff?.name ?? null,
    style: a.tattooDescription,
    priceMin: a.priceMin,
    priceMax: a.priceMax,
    finalPrice: a.finalPrice && a.finalPrice > 0 ? a.finalPrice : null,
    chargeWaived: a.chargeWaived,
    depositAmount: a.depositAmount,
    hasDeposit: context.depositPaid.has(a.id),
    slotConfirmed: a.slotConfirmed,
    notes: a.notes,
    isException: a.isException,
    source: a.source,
    referenceImages: Array.isArray(a.referenceImages)
      ? a.referenceImages.filter((x): x is string => typeof x === 'string')
      : [],
    paymentReceiptUrl: a.paymentReceiptUrl,
    healthDeclarationSigned:
      a.healthDeclarationSigned || (own?.healthDeclarationSigned ?? false),
    healthDeclarationDate:
      (a.healthDeclarationDate ?? own?.healthDeclarationDate)?.toISOString() ??
      null,
    healthDeclarationFileUrl:
      a.healthDeclarationUrl ?? own?.healthDeclarationUrl ?? null,
    medicalNotes: own?.medicalNotes ?? null,
    healthDeclarationAnswers: asRecord(
      a.healthDeclarationAnswers ?? own?.healthDeclarationAnswers,
    ),
    allergies: own?.allergies ?? null,
    googleSyncStatus: a.googleSyncStatus,
    googleEventId: a.googleEventId,
  };
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
