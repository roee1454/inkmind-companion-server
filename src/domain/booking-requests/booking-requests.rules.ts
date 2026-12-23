import { z } from 'zod';

// The JSON columns of `booking_requests` (docs/bot-spec/01-booking-request.md, states 3 and 4).

/** The style of a piece, when the customer names one or plainly describes it (BC-103). The analytics count inquiries by it. */
export const TATTOO_STYLES = ['fine_line', 'lettering', 'realism', 'traditional', 'blackwork', 'geometric', 'watercolor', 'anime', 'japanese', 'other'] as const;
export type TattooStyle = (typeof TATTOO_STYLES)[number];

export const bookingRequestDetailsSchema = z.object({
  description: z.string().min(1).optional(),
  placement: z.string().min(1).optional(),
  /** Centimetres, or the customer's own words for it ("כף יד", "3 אינץ'"; B-45). */
  size: z.union([z.number().positive(), z.string().min(1).max(60)]).optional(),
  style: z.enum(TATTOO_STYLES).optional(),
  /** Storage keys of inspiration images. */
  references: z.array(z.string()).default([]),
  /** A cover-up, sleeve or piece over 20 cm, said at any point: later events still know (B-49). */
  bigPiece: z.boolean().optional(),
  /** The one follow-up question about vague details was asked. */
  followUpAsked: z.boolean().default(false),
  /** The slot the customer named before the request asked for one, as `readSlotWords` parses it; checked once it does (never asked twice). */
  slotText: z.string().min(1).optional(),
  /** B-44: the customer wants the artist's estimate though the size or details stay vague after the follow-up. */
  insistEstimate: z.boolean().optional(),
  /** Artists who turned this request down: not offered again for it (B-22). */
  declinedArtists: z.array(z.string()).optional(),
});
export type BookingRequestDetails = z.infer<typeof bookingRequestDetailsSchema>;

export const bookingEstimateSchema = z
  .object({
    priceMin: z.number().int().nonnegative(),
    priceMax: z.number().int().nonnegative(),
    durationMinutes: z.number().int().positive(),
    /** Sessions the artist expects; the bot books only the first. */
    sessions: z.number().int().positive().default(1),
  })
  .refine((e) => e.priceMax >= e.priceMin, { message: 'priceMax below priceMin' });
export type BookingEstimate = z.infer<typeof bookingEstimateSchema>;

/** Description, placement and size are required before the artist is asked for an estimate. */
/** Enough for the artist's estimate: all three, or a description once the customer insisted after the follow-up (B-44). */
export function detailsComplete(d: BookingRequestDetails): boolean {
  // Inspiration pictures mean the customer has an idea of the look and size: after one question about the rest, the artist
  // takes it from the pictures, whatever the answer was (Roee, 2026-12-18).
  return Boolean(d.description && d.placement && d.size !== undefined) || Boolean(d.insistEstimate && d.followUpAsked && d.description) || Boolean(d.references.length > 0 && d.followUpAsked);
}
