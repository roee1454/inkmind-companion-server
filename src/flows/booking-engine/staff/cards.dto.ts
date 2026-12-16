import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { CARD_KINDS, cardActionSchema } from './cards.rules.js';

export const botCardSchema = z.object({
  kind: z.enum(CARD_KINDS),
  /** The request, deposit or health form the card decides on. */
  entityId: z.string(),
  customerId: z.string(),
  /** The customer's conversation, where the app shows the card beside the messages; null without one. */
  conversationId: z.string().nullable(),
  customerName: z.string().nullable(),
  /** B-28: who the request or appointment is for when it is not the customer. */
  participant: z.string().nullable(),
  /** Since when the card waits. */
  since: z.iso.datetime(),
  actions: z.array(z.string()),
  appointmentKind: z.enum(['consultation', 'session', 'touch_up']).nullable(),
  artistName: z.string().nullable(),
  /** The proposed slot (approval) or the appointment (proof). */
  start: z.iso.datetime().nullable(),
  details: bookingRequestDetailsSchema.nullable(),
  amount: z.number().int().nullable(),
  receiptUrl: z.string().nullable(),
  flagged: z.boolean().nullable(),
});
export type BotCardDto = z.infer<typeof botCardSchema>;

export const botCardsSchema = z.object({ cards: z.array(botCardSchema) });
export class BotCardsDto extends createZodDto(botCardsSchema) {}
export type BotCardsDtoShape = z.infer<typeof botCardsSchema>;

export const botCardDecisionSchema = z.object({ decision: cardActionSchema });
export class BotCardDecisionDto extends createZodDto(botCardDecisionSchema) {}
