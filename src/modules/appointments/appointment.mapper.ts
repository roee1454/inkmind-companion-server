import type {
  Appointment,
  Customer,
  Staff,
} from '../../generated/prisma/client.js';
import type { ProjectContext } from '../payments/project-context.js';
import type { AppointmentDto } from './appointments.dto.js';

export type AppointmentRow = Appointment & {
  customer: Customer;
  staff: Pick<Staff, 'name'> | null;
};

export function toAppointmentDto(
  a: AppointmentRow,
  context: ProjectContext,
): AppointmentDto {
  const customer = a.customer;
  return {
    id: a.id,
    projectId: a.projectId,
    kind: a.kind,
    projectPosition: context.positions.get(a.id) ?? null,
    projectBalance: a.projectId
      ? (context.balances.get(a.projectId) ?? null)
      : null,
    customerId: a.customerId,
    chatId: customer.whatsappChatId,
    staffId: a.staffId,
    startTime: a.startTime.toISOString(),
    durationMinutes: a.durationMinutes,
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
