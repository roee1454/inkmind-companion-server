import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  AppointmentKind,
  AppointmentStatus,
  DepositApplication,
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/enums.js';
import { projectBalanceSchema } from '../appointments/appointments.dto.js';

const amount = z.number().int().positive().max(1_000_000);

export const projectFinanceSchema = z.object({
  projectId: z.string(),
  title: z.string(),
  appointments: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(AppointmentKind),
      status: z.enum(AppointmentStatus),
      startTime: z.iso.datetime(),
      finalPrice: z.number().int().nullable(),
      chargeWaived: z.boolean(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      appointmentId: z.string().nullable(),
      kind: z.enum(PaymentKind),
      method: z.enum(PaymentMethod),
      amount: z.number().int(),
      status: z.enum(PaymentStatus),
      receivedAt: z.iso.datetime().nullable(),
    }),
  ),
  balance: projectBalanceSchema,
  quoteMin: z.number().int().nullable(),
  quoteMax: z.number().int().nullable(),
  /** How many sessions the piece was estimated at, when someone said. */
  estimatedSessions: z.number().int().nullable(),
  /** The studio's policy for where a deposit is suggested against. */
  depositApplication: z.enum(DepositApplication),
});

export const closeSessionSchema = z.object({
  /** Null only together with `chargeWaived`. */
  finalPrice: amount.nullable(),
  chargeWaived: z.boolean(),
  /** What was paid on the spot; deposits paid earlier are already in the ledger. */
  payments: z
    .array(z.object({ method: z.enum(PaymentMethod), amount }))
    .max(10),
  note: z.string().max(500).optional(),
  /** This was the project's last session: the project is completed in the same transaction. */
  completesProject: z.boolean(),
});

export class ProjectFinanceDto extends createZodDto(projectFinanceSchema) {}
export class CloseSessionDto extends createZodDto(closeSessionSchema) {}
