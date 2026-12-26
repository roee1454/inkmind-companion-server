import { z } from 'zod';
import { artistEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';

// Decision cards (docs/bot-spec, stage 6): a card is not stored, it is an entity waiting for staff.
// A request waiting for an estimate or for approval, a payment proof, a flagged health form, and a deposit of
// an appointment that did not take place to settle (B-65), and an appointment whose customer may not have come (BC-188).

export const CARD_KINDS = ['estimate', 'approval', 'proof', 'health_form', 'settlement', 'arrival'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export const REJECTION_REASONS = {
  artist_unavailable: 'האמן לא זמין במועד הזה. אפשר לבחור מועד אחר?',
  slot_reserved: 'המועד הזה כבר שמור. אפשר לבחור מועד אחר?',
  needs_more_time: 'העבודה צריכה יותר זמן ממה שנכנס במועד הזה. אפשר לבחור מועד אחר?',
} as const;

export const cardActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('estimate'), estimate: artistEstimateSchema }),
  z.object({ action: z.literal('needs_consultation') }),
  z.object({ action: z.literal('decline') }),
  z.object({ action: z.literal('approve') }),
  z.object({ action: z.literal('propose_slot'), start: z.iso.datetime() }),
  z.object({
    action: z.literal('reject'),
    reason: z.enum(['artist_unavailable', 'slot_reserved', 'needs_more_time', 'other']),
    /** Sent to the customer as written when the reason is `other`. */
    text: z.string().trim().min(1).max(1000).optional(),
  }),
  z.object({ action: z.literal('verify') }),
  z.object({ action: z.literal('unrelated') }),
  z.object({ action: z.literal('will_talk') }),
  z.object({ action: z.literal('refund') }),
  z.object({ action: z.literal('forfeit') }),
  z.object({ action: z.literal('credit') }),
  z.object({ action: z.literal('arrived') }),
  z.object({ action: z.literal('no_show') }),
]);
export type CardAction = z.infer<typeof cardActionSchema>;

/** Which actions each card takes. */
export const CARD_ACTIONS: Record<CardKind, readonly CardAction['action'][]> = {
  estimate: ['estimate', 'needs_consultation', 'decline'],
  approval: ['approve', 'propose_slot', 'reject'],
  proof: ['verify', 'reject', 'unrelated'],
  health_form: ['approve', 'reject', 'will_talk'],
  settlement: ['refund', 'forfeit', 'credit'],
  arrival: ['arrived', 'no_show'],
};

/** The text the customer hears for a rejected slot: a fixed reason, or the staff's own words for "other". */
export function rejectionText(action: Extract<CardAction, { action: 'reject' }>): string | null {
  return action.reason === 'other' ? (action.text ?? null) : REJECTION_REASONS[action.reason];
}
