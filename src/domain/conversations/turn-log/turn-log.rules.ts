import { z } from 'zod';

// The shapes of a reading and a decision belong to the engine (flows/booking-engine), which this tier
// cannot import; the log keeps them as plain JSON objects and the engine's own schemas read them back.
const jsonObject = z.record(z.string(), z.json());

export const botTurnEntrySchema = z.object({
  conversationId: z.string().min(1),
  messageId: z.string().min(1).nullable(),
  focus: z.object({ entity: z.string(), id: z.string(), state: z.string() }).nullable(),
  question: jsonObject.nullable(),
  interpretation: jsonObject.nullable(),
  decision: jsonObject,
  costUsd: z.number().nonnegative().nullable(),
});
export type BotTurnEntry = z.input<typeof botTurnEntrySchema>;

export const botTurnEndSchema = z.object({
  outcome: z.enum(['sent', 'draft_sent', 'draft_edited', 'draft_discarded', 'handed_off', 'silent', 'superseded']),
  replyText: z.string().nullable().optional(),
  staffText: z.string().nullable().optional(),
});
export type BotTurnEnd = z.infer<typeof botTurnEndSchema>;

/** A draft staff sent with changes counts as edited, so the improvement loop sees what they changed. */
export function draftOutcome(drafted: string, sent: string | null): BotTurnEnd {
  if (sent === null) return { outcome: 'draft_discarded', replyText: drafted };
  return sent.trim() === drafted.trim()
    ? { outcome: 'draft_sent', replyText: drafted }
    : { outcome: 'draft_edited', replyText: drafted, staffText: sent };
}
