import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../../generated/prisma/enums.js';
import { pipelineProjectSchema } from '../../projects/projects.dto.js';

export const customerOverviewSchema = z.object({
  conversationId: z.string().nullable(),
  /** The customer's projects the viewer may see, as the leads board shows them. */
  projects: z.array(pipelineProjectSchema),
  /** Payments on those projects, newest first. */
  payments: z.array(
    z.object({
      id: z.string(),
      appointmentId: z.string().nullable(),
      kind: z.enum(PaymentKind),
      method: z.enum(PaymentMethod),
      amount: z.number().int(),
      status: z.enum(PaymentStatus),
      receivedAt: z.iso.datetime().nullable(),
      createdAt: z.iso.datetime(),
      projectId: z.string(),
      projectTitle: z.string(),
    }),
  ),
  totals: z.object({
    /** Verified deposits and payments, net of verified refunds. */
    paid: z.number().int(),
    due: z.number().int(),
    credit: z.number().int(),
    /** Receipts the customer sent that nobody checked yet. */
    awaitingVerification: z.number().int(),
  }),
});

export class CustomerOverviewDto extends createZodDto(customerOverviewSchema) {}
