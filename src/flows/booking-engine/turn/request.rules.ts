import {
  type BookingRequestDetails,
  bookingRequestDetailsSchema,
  detailsComplete,
} from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import type { BookingRequestMachineFacts } from '../../../domain/booking-requests/machine/machine.rules.js';
import { slotVars } from '../reply/text.rules.js';
import { partHours, readSlotWords } from '../slots/slot.rules.js';
import type { RequestData } from './decision/decision.rules.js';

/** Over this many centimetres a piece goes to a consultation (docs/bot-spec/01, state 3). */
const BIG_PIECE_CM = 20;

/** The description the interpreter gives words that only point at a picture (prompts/interpreter.md). */
const BY_PICTURE = 'לפי התמונה';

/** The stored details with what the customer just added; what was said once is not asked again. */
export function mergeDetails(stored: unknown, patch: RequestData['details'] & { bigPiece?: boolean; insistEstimate?: boolean }, opts: { append?: boolean } = {}): BookingRequestDetails {
  const current = bookingRequestDetailsSchema.parse(stored ?? {});
  const merged = { ...current, ...patch, ...(current.bigPiece || patch?.bigPiece ? { bigPiece: true } : {}) };
  // B-21: "וגם שם של אמא שלי מתחת" while the artist prepares the estimate adds to the piece; it does not replace it.
  const before = current.description;
  const added = patch?.description;
  // BC-189: "כזה" with a picture is read as "by the picture", which says less than the idea already given.
  if (before && added === BY_PICTURE) merged.description = before;
  if (opts.append && before && added && added !== BY_PICTURE && !added.includes(before) && !before.includes(added)) merged.description = `${before}; ${added}`;
  return merged;
}

/** The one day the open question is about: of the slots it offered, or kept with "would you like an appointment?". */
export function offeredDay(q: BotQuestion | null): Date | null {
  if (q?.kind === 'want_slot') return q.slotText ? fromYmd(q.slotText) : null;
  if (q?.kind !== 'choose_slot' || !q.options.length) return null;
  const days = new Set(q.options.map((o) => toYmd(new Date(o.value))));
  return days.size === 1 ? new Date(q.options[0]!.value) : null;
}

/** The day or hour words a decision carries, with when they were said: they are read from then (B3). */
export const slotSaid = (text: string | undefined) => (text ? { slotText: text } : {});

export function isBigPiece(details: BookingRequestDetails, saidBig: boolean): boolean {
  return saidBig || details.bigPiece === true || (typeof details.size === 'number' && details.size > BIG_PIECE_CM);
}

export function requestFacts(input: {
  kind: 'consultation' | 'session' | null;
  details: BookingRequestDetails;
  bigPiece: boolean;
  slotCheck?: BookingRequestMachineFacts['slotCheck'];
  staffApproval: boolean;
  /** The chosen artist is away for days (R8). */
  artistAway?: boolean;
  /** Pictures that came with this turn and are not stored on the request yet. */
  pendingReferences?: number;
}): BookingRequestMachineFacts {
  const seen = { ...input.details, references: [...input.details.references, ...Array.from({ length: input.pendingReferences ?? 0 }, () => '')] };
  const complete = detailsComplete(seen);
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

/**
 * The slot a waitlist request names: an exact time in the words, else the taken one the customer had
 * asked for. A bare hour ("14:00") is on the day of the slot being talked about, never today (C1); a past
 * or same-day time is not waited for.
 */
export function wantedStart(slotText: string | null, askedFor: string | null, proposed: Date | null, now: Date): string | null {
  const reference = askedFor ? new Date(askedFor) : proposed;
  const words = slotText ? readSlotWords(slotText, reference) : null;
  const start = words?.kind === 'exact' ? words.start : null;
  if (start && !sameDay(start, now) && start > now) return start.toISOString();
  return askedFor;
}

/** B-70: the hours the customer said with the waitlist ask ("ברביעי בערב"), kept as the entry's window. */
export function wantedHours(slotText: string | null, anchor: Date | null): { from: number; to: number } | undefined {
  const words = slotText ? readSlotWords(slotText, anchor) : null;
  return words?.kind === 'day' ? partHours(words.timeOfDay, words.fromHour) : undefined;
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

/** BC-084: the request was confirmed in the same turn it was proposed, so the "just checking" its proposal sends is not said. */
export function withoutConfirmation<S extends { entity: string; id: string; effects: readonly string[] }>(steps: readonly S[], id: string): S[] {
  return steps.map((s) => (s.entity === 'booking_requests' && s.id === id ? { ...s, effects: s.effects.filter((e) => e !== 'send_slot_confirmation') } : s));
}
