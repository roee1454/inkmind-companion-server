import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { blacklistReasonSchema } from '../../../domain/customers/customers.dto.js';
import { CARD_KINDS, cardActionSchema } from './cards.rules.js';

export const botCardSchema = z.object({
  kind: z.enum(CARD_KINDS),
  /** The request, deposit, health form or appointment the card decides on. */
  entityId: z.string(),
  customerId: z.string(),
  /** The customer's conversation, where the app shows the card beside the messages; null without one. */
  conversationId: z.string().nullable(),
  customerName: z.string().nullable(),
  /**
   * BC-102: the customer is on the studio's blacklist: why, and the studio's note. Null for everyone else. The card is
   * decided like any other; the mark is there so the decision is made knowing it.
   */
  customerBlacklist: z.object({ reason: blacklistReasonSchema, note: z.string().nullable() }).nullable(),
  /** B-28: who the request or appointment is for when it is not the customer. */
  participant: z.string().nullable(),
  /** Since when the card waits. */
  since: z.iso.datetime(),
  actions: z.array(z.string()),
  appointmentKind: z.enum(['consultation', 'session', 'touch_up']).nullable(),
  artistName: z.string().nullable(),
  /** The proposed slot (approval) or the appointment (proof, settlement, arrival). */
  start: z.iso.datetime().nullable(),
  details: bookingRequestDetailsSchema.nullable(),
  /** BC-174: the artist's own terms for the job, on an approval card; null for a consultation and on other cards. */
  estimate: z.object({ durationMinutes: z.number().int(), priceMin: z.number().int().nullable(), priceMax: z.number().int().nullable(), deposit: z.number().int() }).nullable(),
  amount: z.number().int().nullable(),
  /** The deposit receipt as a time-limited link to the file (BC-069); null when there is none. */
  receiptUrl: z.string().nullable(),
  /**
   * BC-069: the inspiration pictures of the request as time-limited links, full size, in the order the customer sent
   * them; `downloadUrl` saves the file under its name. Empty on other cards.
   */
  referenceImages: z.array(
    z.object({ url: z.string(), downloadUrl: z.string(), name: z.string() }),
  ),
  flagged: z.boolean().nullable(),
  /**
   * A health form card: what the customer answered, question and answer in the form's order, so staff read it
   * before they approve. `alert` marks an answer that needs a look. Empty on other cards.
   */
  healthAnswers: z.array(z.object({ question: z.string(), answer: z.string(), alert: z.boolean() })),
});
export type BotCardDto = z.infer<typeof botCardSchema>;

export const botCardsSchema = z.object({ cards: z.array(botCardSchema) });
export class BotCardsDto extends createZodDto(botCardsSchema) {}
export type BotCardsDtoShape = z.infer<typeof botCardsSchema>;

export const botCardDecisionSchema = z.object({ decision: cardActionSchema });
export class BotCardDecisionDto extends createZodDto(botCardDecisionSchema) {}
