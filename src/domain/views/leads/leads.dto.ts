import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ConversationState } from '../../../generated/prisma/enums.js';

export const leadSchema = z.object({
  /** The customer's id. */
  id: z.string(),
  conversationId: z.string().nullable(),
  name: z.string().nullable(),
  phone: z.string(),
  /** The conversation's dialogue state; NEW when the customer has no conversation yet. */
  stage: z.enum(ConversationState),
  source: z.string().nullable(),
  assignedStaffId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class LeadDto extends createZodDto(leadSchema) {}
