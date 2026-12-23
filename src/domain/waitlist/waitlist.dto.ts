import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { waitlistWindowSchema } from './waitlist.rules.js';

export const waitlistEntrySchema = z.object({
  id: z.string(),
  customerId: z.string(),
  customerName: z.string().nullable(),
  customerPhone: z.string().nullable(),
  /** The customer's conversation, to open from the entry. */
  conversationId: z.string().nullable(),
  status: z.enum(['watching', 'offered']),
  /** 1 is next in line for this artist. */
  place: z.number().int().positive(),
  /** The artist waited for; null waits for any. */
  artistId: z.string().nullable(),
  artistName: z.string().nullable(),
  /** The slot waited for: with an appointment the entry is on it alone; without one, the time first asked for. */
  wantedStart: z.iso.datetime().nullable(),
  /** Without an appointment: the days (0 Sunday) and hours taken. */
  window: waitlistWindowSchema.nullable(),
  /** The appointment the customer would move, if any. */
  currentAppointmentId: z.string().nullable(),
  currentAppointmentStart: z.iso.datetime().nullable(),
  /** The piece of that appointment, else the one the conversation is about. */
  projectId: z.string().nullable(),
  projectTitle: z.string().nullable(),
  /** The slot offered now, while the status is `offered`. */
  offeredStart: z.iso.datetime().nullable(),
  joinedAt: z.iso.datetime(),
});
export const waitlistSchema = z.object({ entries: z.array(waitlistEntrySchema) });
export class WaitlistDto extends createZodDto(waitlistSchema) {}
export type WaitlistDtoShape = z.infer<typeof waitlistSchema>;
