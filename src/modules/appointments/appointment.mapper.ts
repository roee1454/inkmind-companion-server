import type {
  Appointment,
  Customer,
  Payment,
  Staff,
} from '../../generated/prisma/client.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import {
  computeProjectBalance,
  type LedgerAppointment,
  type LedgerPayment,
  type ProjectBalance,
} from '../payments/balance.rules.js';
import {
  computeProjectPositions,
  type ProjectPosition,
} from './project-position.rules.js';
import type { AppointmentDto } from './appointments.dto.js';

export type AppointmentRow = Appointment & {
  customer: Customer;
  staff: Pick<Staff, 'name'> | null;
};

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

/** Rows saved before `kind` existed may lack it; derive it from the legacy `type`. */
export const kindOf = (
  a: Pick<Appointment, 'kind' | 'type'>,
): AppointmentKind =>
  a.kind ?? (a.type === 'sketch' ? 'consultation' : 'session');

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
      kind: kindOf(a),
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

export function toAppointmentDto(
  a: AppointmentRow,
  context: ProjectContext,
): AppointmentDto {
  const customer = a.customer;
  return {
    id: a.id,
    projectId: a.projectId,
    kind: kindOf(a),
    projectPosition: context.positions.get(a.id) ?? null,
    projectBalance: a.projectId
      ? (context.balances.get(a.projectId) ?? null)
      : null,
    customerId: a.customerId,
    chatId: customer.whatsappChatId,
    staffId: a.staffId,
    type: a.type,
    startTime: a.startTime.toISOString(),
    durationMinutes: a.durationMinutes ?? 120,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    leadName: customer.name ?? a.customerNameOverride,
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
      a.healthDeclarationSigned || customer.healthDeclarationSigned,
    healthDeclarationDate:
      (
        a.healthDeclarationDate ?? customer.healthDeclarationDate
      )?.toISOString() ?? null,
    healthDeclarationFileUrl:
      a.healthDeclarationUrl ?? customer.healthDeclarationUrl,
    medicalNotes: customer.medicalNotes,
    healthDeclarationAnswers: asRecord(
      a.healthDeclarationAnswers ?? customer.healthDeclarationAnswers,
    ),
    allergies: customer.allergies,
    googleSyncStatus: a.googleSyncStatus,
    googleEventId: a.googleEventId,
  };
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
