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

const terms = z.object({
  durationMinutes: z.number().int().positive(),
  /** BC-174: the deposit of this job, in whole currency units; 0 is the artist's "no deposit". */
  deposit: z.number().int().nonnegative(),
  /** Sessions the artist expects; the bot books only the first. */
  sessions: z.number().int().positive().default(1),
});
const priceOrder = (e: { priceMin: number | null; priceMax: number | null }) => e.priceMin === null || e.priceMax === null || e.priceMax >= e.priceMin;

/** What the artist answers an estimate card with: every job has a price, a length and a deposit of its own (BC-174). */
export const artistEstimateSchema = terms
  .extend({ priceMin: z.number().int().nonnegative(), priceMax: z.number().int().nonnegative() })
  .refine(priceOrder, { message: 'priceMax below priceMin' })
  .refine((e) => e.deposit <= e.priceMax, { message: 'deposit above priceMax' });
export type ArtistEstimate = z.infer<typeof artistEstimateSchema>;

/** The terms a request books by: the artist's estimate, or those of the appointment it follows, which may have no price. */
export const bookingEstimateSchema = terms
  .extend({
    priceMin: z.number().int().nonnegative().nullable(),
    priceMax: z.number().int().nonnegative().nullable(),
    /** BC-193: the part of `deposit` the customer paid before, at the consultation of the same project. */
    depositPaid: z.number().int().positive().optional(),
  })
  .refine(priceOrder, { message: 'priceMax below priceMin' });
export type BookingEstimate = z.infer<typeof bookingEstimateSchema>;

/** A consultation is always this long. */
export const CONSULTATION_MINUTES = 120;
/** "Is Tuesday free?" before the artist has estimated is answered for a slot this long; nothing is booked by it (BC-085). */
const PROBE_MINUTES = 120;

/** How long a slot of the request must be. A tattoo reaches the slot stage only with an estimate (BC-174). */
export function slotMinutes(estimate: unknown): number {
  return estimate === null || estimate === undefined ? PROBE_MINUTES : bookingEstimateSchema.parse(estimate).durationMinutes;
}

/** BC-174: a moved or cancelled appointment is booked again on its own terms, as they are now. */
export function termsOf(
  a: { priceMin: number | null; priceMax: number | null; durationMinutes: number | null; deposit: { amount: number } | null },
  sessions = 1,
): BookingEstimate {
  return {
    priceMin: a.priceMin,
    priceMax: a.priceMax ?? a.priceMin,
    durationMinutes: a.durationMinutes ?? CONSULTATION_MINUTES,
    deposit: a.deposit?.amount ?? 0,
    sessions,
  };
}

/** The tattoo in one line, as the artist reads it on the appointment. */
export function describeTattoo(d: Pick<BookingRequestDetails, 'description' | 'placement' | 'size'>): string | null {
  const size = typeof d.size === 'number' ? `${d.size} ס"מ` : d.size;
  return [d.description, d.placement, size].filter(Boolean).join(', ') || null;
}

/** Description, placement and size are required before the artist is asked for an estimate. */
/** Enough for the artist's estimate: all three, or a description once the customer insisted after the follow-up (B-44). */
export function detailsComplete(d: BookingRequestDetails): boolean {
  // Inspiration pictures mean the customer has an idea of the look and size: after one question about the rest, the artist
  // takes it from the pictures, whatever the answer was (Roee, 2026-12-18).
  return Boolean(d.description && d.placement && d.size !== undefined) || Boolean(d.insistEstimate && d.followUpAsked && d.description) || Boolean(d.references.length > 0 && d.followUpAsked);
}
