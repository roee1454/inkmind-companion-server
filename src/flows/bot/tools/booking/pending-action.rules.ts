import { z } from 'zod';

/** How long an unanswered "are you sure?" stays valid. After that the customer is asked again. */
export const PENDING_ACTION_TTL_MS = 30 * 60 * 1000;

/** A step the bot asked the customer to confirm and has not executed yet. */
export const pendingActionSchema = z.object({
  kind: z.literal('cancel_appointment'),
  appointmentId: z.string(),
  askedAt: z.iso.datetime(),
});
export type PendingAction = z.infer<typeof pendingActionSchema>;

export function parsePendingAction(value: unknown): PendingAction | null {
  const parsed = pendingActionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Whether the customer has answered the "are you sure?" about this appointment. It must be the question the bot
 * asked, asked recently, and the customer must have written since: a model that asks and confirms in the same
 * turn, or acts on a request from days ago, does not pass.
 */
export function cancellationConfirmed(input: {
  pending: PendingAction | null;
  appointmentId: string;
  lastInboundAt: Date | null;
  now: Date;
}): boolean {
  const { pending, appointmentId, lastInboundAt, now } = input;
  if (!pending || pending.kind !== 'cancel_appointment') return false;
  if (pending.appointmentId !== appointmentId) return false;
  const askedAt = new Date(pending.askedAt);
  if (now.getTime() - askedAt.getTime() > PENDING_ACTION_TTL_MS) return false;
  return lastInboundAt !== null && lastInboundAt.getTime() > askedAt.getTime();
}
