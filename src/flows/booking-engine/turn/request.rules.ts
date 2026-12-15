import {
  bookingEstimateSchema,
  type BookingRequestDetails,
  bookingRequestDetailsSchema,
  detailsComplete,
} from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BookingRequestMachineFacts } from '../../../domain/booking-requests/machine/machine.rules.js';
import { slotVars } from '../reply/text.rules.js';
import { readSlotWords } from '../slots/slot.rules.js';
import type { RequestData } from './turn.rules.js';

/** Over this many centimetres a piece goes to a consultation (docs/bot-spec/01, state 3). */
const BIG_PIECE_CM = 20;
/** A slot with no estimate yet (a consultation) is checked as two hours, as the appointment will be booked. */
const DEFAULT_SLOT_MINUTES = 120;

/** The stored details with what the customer just added; what was said once is not asked again. */
export function mergeDetails(stored: unknown, patch: RequestData['details'] & { bigPiece?: boolean }, opts: { append?: boolean } = {}): BookingRequestDetails {
  const current = bookingRequestDetailsSchema.parse(stored ?? {});
  const merged = { ...current, ...patch, ...(current.bigPiece || patch?.bigPiece ? { bigPiece: true } : {}) };
  // B-21: "וגם שם של אמא שלי מתחת" while the artist prepares the estimate adds to the piece; it does not replace it.
  const before = current.description;
  const added = patch?.description;
  if (opts.append && before && added && !added.includes(before) && !before.includes(added)) merged.description = `${before}; ${added}`;
  return merged;
}

export function isBigPiece(details: BookingRequestDetails, saidBig: boolean): boolean {
  return saidBig || details.bigPiece === true || (typeof details.size === 'number' && details.size > BIG_PIECE_CM);
}

export function slotMinutes(estimate: unknown): number {
  return estimate === null || estimate === undefined ? DEFAULT_SLOT_MINUTES : bookingEstimateSchema.parse(estimate).durationMinutes;
}

export function requestFacts(input: {
  kind: 'consultation' | 'session' | null;
  details: BookingRequestDetails;
  bigPiece: boolean;
  slotCheck?: BookingRequestMachineFacts['slotCheck'];
  staffApproval: boolean;
  /** The chosen artist is away for days (R8). */
  artistAway?: boolean;
}): BookingRequestMachineFacts {
  const complete = detailsComplete(input.details);
  return {
    kind: input.kind,
    artistAway: input.artistAway ?? false,
    bigPiece: input.bigPiece,
    detailsComplete: complete,
    vagueAfterFollowUp: input.details.followUpAsked && !complete,
    slotCheck: input.slotCheck ?? 'invalid',
    staffApproval: input.staffApproval,
  };
}

/** "14:00", "ב-14", "בשעה 14:30": an hour with no day, which belongs to the slot being talked about. */
const HOUR_ONLY = /^(?:ב|ל)?-?\s*(?:בשעה\s*)?(?:[01]?\d|2[0-3])(?:[:.][0-5]\d)?$/u;

/**
 * The slot a waitlist request names: an exact time in the words, else the taken one the customer had
 * asked for. A bare hour ("14:00") is on the day of the slot being talked about, never today (C1); a past
 * or same-day time is not waited for.
 */
export function wantedStart(slotText: string | null, askedFor: string | null, proposed: Date | null, now: Date): string | null {
  const words = slotText ? readSlotWords(slotText, now) : null;
  const reference = askedFor ? new Date(askedFor) : proposed;
  let start = words?.kind === 'exact' ? words.start : null;
  if (start && reference && slotText && HOUR_ONLY.test(slotText.trim()))
    start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), start.getHours(), start.getMinutes());
  if (start && !sameDay(start, now) && start > now) return start.toISOString();
  return askedFor;
}

/** "רביעי 23.12" for a YYYY-MM-DD day. */
export function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const v = slotVars(new Date(y!, m! - 1, d!, 12));
  return `${v.weekday} ${v.date}`;
}
function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
