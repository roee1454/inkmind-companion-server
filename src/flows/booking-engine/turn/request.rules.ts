import {
  bookingEstimateSchema,
  type BookingRequestDetails,
  bookingRequestDetailsSchema,
  detailsComplete,
} from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BookingRequestMachineFacts } from '../../../domain/booking-requests/machine/machine.rules.js';
import type { RequestData } from './turn.rules.js';

/** Over this many centimetres a piece goes to a consultation (docs/bot-spec/01, state 3). */
const BIG_PIECE_CM = 20;
/** A slot with no estimate yet (a consultation) is checked as two hours, as the appointment will be booked. */
const DEFAULT_SLOT_MINUTES = 120;

/** The stored details with what the customer just added; what was said once is not asked again. */
export function mergeDetails(stored: unknown, patch: RequestData['details']): BookingRequestDetails {
  const current = bookingRequestDetailsSchema.parse(stored ?? {});
  return { ...current, ...patch };
}

export function isBigPiece(details: BookingRequestDetails, saidBig: boolean): boolean {
  return saidBig || (typeof details.size === 'number' && details.size > BIG_PIECE_CM);
}

export function slotMinutes(estimate: unknown): number {
  return estimate === null || estimate === undefined ? DEFAULT_SLOT_MINUTES : bookingEstimateSchema.parse(estimate).durationMinutes;
}

export function requestFacts(input: {
  kind: 'consultation' | 'session' | null;
  details: BookingRequestDetails;
  bigPiece: boolean;
  activeArtists: number;
  slotCheck?: BookingRequestMachineFacts['slotCheck'];
  staffApproval: boolean;
}): BookingRequestMachineFacts {
  const complete = detailsComplete(input.details);
  return {
    kind: input.kind,
    singleArtist: input.activeArtists === 1,
    // Artists' time off is not read yet: an away artist is offered like any other until it is.
    artistAway: false,
    bigPiece: input.bigPiece,
    detailsComplete: complete,
    vagueAfterFollowUp: input.details.followUpAsked && !complete,
    slotCheck: input.slotCheck ?? 'invalid',
    staffApproval: input.staffApproval,
  };
}
