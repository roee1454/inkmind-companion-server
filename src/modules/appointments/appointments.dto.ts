import { DEFAULT_APPOINTMENT_MINUTES } from '../../common/domain/appointment-status.js';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  AppointmentKind,
  AppointmentSource,
  AppointmentStatus,
  AppointmentType,
  GoogleSyncStatus,
} from '../../generated/prisma/enums.js';

const money = z.number().int().min(0).max(1_000_000);
const instant = z.iso.datetime({ offset: true });

export const projectPositionSchema = z.object({
  /** Which session of the project this is (cancelled and missed ones don't count); null for non-sessions. */
  sessionNumber: z.number().int().nullable(),
  sessionCount: z.number().int(),
  hasConsultation: z.boolean(),
  appointmentCount: z.number().int(),
});

export const projectBalanceSchema = z.object({
  /** Final prices of the project's completed, charged sessions. */
  billed: z.number().int(),
  /** Verified deposits and payments. */
  paid: z.number().int(),
  refunded: z.number().int(),
  /** Still owed by the customer (never negative). */
  due: z.number().int(),
  /** Paid beyond what has been billed so far, typically a deposit for a session still ahead. */
  credit: z.number().int(),
});

export const appointmentSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  kind: z.enum(AppointmentKind),
  projectPosition: projectPositionSchema.nullable(),
  projectBalance: projectBalanceSchema.nullable(),
  customerId: z.string(),
  /** WhatsApp chat id of the customer, for opening the conversation. */
  chatId: z.string().nullable(),
  staffId: z.string().nullable(),
  type: z.enum(AppointmentType),
  /** UTC instant; show it in the studio's timezone. */
  startTime: z.iso.datetime(),
  durationMinutes: z.number().int(),
  status: z.enum(AppointmentStatus),
  createdAt: z.iso.datetime(),
  leadName: z.string().nullable(),
  leadPhone: z.string().nullable(),
  staffName: z.string().nullable(),
  /** The customer's description of the piece. */
  style: z.string().nullable(),
  priceMin: z.number().int().nullable(),
  priceMax: z.number().int().nullable(),
  finalPrice: z.number().int().nullable(),
  chargeWaived: z.boolean(),
  depositAmount: z.number().int().nullable(),
  /** A verified deposit exists in the payments ledger. */
  hasDeposit: z.boolean(),
  slotConfirmed: z.boolean(),
  notes: z.string().nullable(),
  /** Booked outside working hours or on a closure on purpose. */
  isException: z.boolean(),
  source: z.enum(AppointmentSource).nullable(),
  referenceImages: z.array(z.string()),
  paymentReceiptUrl: z.string().nullable(),
  healthDeclarationSigned: z.boolean(),
  healthDeclarationDate: z.iso.datetime().nullable(),
  healthDeclarationFileUrl: z.string().nullable(),
  medicalNotes: z.string().nullable(),
  healthDeclarationAnswers: z.record(z.string(), z.unknown()).nullable(),
  allergies: z.string().nullable(),
  googleSyncStatus: z.enum(GoogleSyncStatus).nullable(),
  googleEventId: z.string().nullable(),
});

export const appointmentsQuerySchema = z.object({
  /** Appointments starting at or after this instant. */
  from: instant.optional(),
  /** Appointments starting before this instant. */
  to: instant.optional(),
  staffId: z.string().optional(),
  customerId: z.string().optional(),
  projectId: z.string().optional(),
});

export const createAppointmentSchema = z.object({
  customerId: z.string().min(1),
  /** Continue an existing project of the customer; empty starts a new one. */
  projectId: z.string().min(1).nullish(),
  staffId: z.string().min(1).nullish(),
  startTime: instant,
  durationMinutes: z
    .number()
    .int()
    .min(5)
    .max(1440)
    .default(DEFAULT_APPOINTMENT_MINUTES),
  type: z.enum(AppointmentType).optional(),
  kind: z.enum(AppointmentKind).optional(),
  tattooDescription: z.string().max(2000).optional(),
  priceMin: money.nullish(),
  priceMax: money.nullish(),
  depositAmount: money.nullish(),
  status: z.enum(AppointmentStatus).default('pending'),
  /** Record the deposit as received in the payments ledger. */
  depositPaid: z.boolean().optional(),
  notes: z.string().max(5000).optional(),
  /** Staff acknowledge the slot is outside working hours or on a closure. */
  allowException: z.boolean().default(false),
  leadName: z.string().max(200).optional(),
  leadPhone: z.string().max(40).optional(),
});

export const updateAppointmentSchema = z.object({
  customerId: z.string().min(1).optional(),
  staffId: z.string().min(1).nullish(),
  startTime: instant.optional(),
  durationMinutes: z.number().int().min(5).max(1440).optional(),
  type: z.enum(AppointmentType).optional(),
  kind: z.enum(AppointmentKind).optional(),
  tattooDescription: z.string().max(2000).optional(),
  priceMin: money.nullish(),
  priceMax: money.nullish(),
  depositAmount: money.nullish(),
  status: z.enum(AppointmentStatus).optional(),
  depositPaid: z.boolean().optional(),
  notes: z.string().max(5000).optional(),
  allowException: z.boolean().optional(),
  leadName: z.string().max(200).optional(),
  leadPhone: z.string().max(40).optional(),
  healthDeclarationSigned: z.boolean().optional(),
  healthDeclarationDate: instant.nullish(),
  healthDeclarationFileUrl: z.string().max(2000).nullish(),
});

export class AppointmentDto extends createZodDto(appointmentSchema) {}
export class AppointmentsQueryDto extends createZodDto(
  appointmentsQuerySchema,
) {}
export class CreateAppointmentDto extends createZodDto(
  createAppointmentSchema,
) {}
export class UpdateAppointmentDto extends createZodDto(
  updateAppointmentSchema,
) {}
