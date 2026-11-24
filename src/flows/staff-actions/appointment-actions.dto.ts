import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const sendPriceQuoteSchema = z.object({
  priceMinIls: z.number().int().min(0),
  priceMaxIls: z.number().int().min(0),
  depositAmount: z.number().int().min(0),
  durationMinutes: z.number().int().min(15).optional(),
  /** A new slot for the appointment, with `timeSlot`: checked against the artist's availability. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  timeSlot: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** The artist's estimate of the sessions; null = not known yet; omitted = one session. */
  estimatedSessions: z.number().int().min(1).max(50).nullable().optional(),
});

export class SendPriceQuoteDto extends createZodDto(sendPriceQuoteSchema) {}
