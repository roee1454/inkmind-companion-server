import { defineMachine, type MachineMove } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/01-booking-request.md. Collects kind, artist, details (tattoo only) and a slot until
// the slot is approved; then an appointment is born held. No money here, so leaving is always free.

export type BookingRequestMachineState =
  | 'choosing_kind'
  | 'choosing_artist'
  | 'collecting_details'
  | 'awaiting_estimate'
  | 'choosing_slot'
  | 'confirming_slot'
  | 'awaiting_staff'
  | 'approved'
  | 'cancelled'
  | 'abandoned';

export type BookingRequestMachineEvent =
  | 'kind_chosen'
  | 'artist_chosen'
  | 'artist_return_accepted'
  | 'other_artist_requested'
  | 'details_given'
  | 'details_added'
  | 'consultation_accepted'
  | 'staff_estimated'
  | 'staff_needs_consultation'
  | 'staff_declined'
  | 'estimate_reminder_due'
  | 'slot_proposed'
  | 'slot_confirmed'
  | 'slot_change_requested'
  | 'staff_approved'
  | 'staff_proposed_slot'
  | 'staff_rejected'
  | 'slot_taken_by_staff'
  | 'staff_reminder_due'
  | 'cancelled'
  | 'nudge_due'
  | 'abandon_due';

export interface BookingRequestMachineFacts {
  /** The kind on the request after this event (a customer may switch to a consultation). */
  readonly kind: 'consultation' | 'session' | null;
  /** The chosen artist is away and the customer has not yet accepted the return date. */
  readonly artistAway: boolean;
  /** Cover-up, over 20 cm or a sleeve: the consultation branch. */
  readonly bigPiece: boolean;
  readonly detailsComplete: boolean;
  /** Still vague or no size after one follow-up question. */
  readonly vagueAfterFollowUp: boolean;
  /** The code's verdict on the slot: bookable, taken, or against the rules (past, today, beyond the horizon, closed). */
  readonly slotCheck: 'ok' | 'taken' | 'invalid';
  /** `Settings.staffApprovalBeforeHold`. */
  readonly staffApproval: boolean;
}

export type BookingRequestMachineEffect =
  | 'list_artists'
  | 'ask_artist_return_ok'
  | 'ask_missing_details'
  | 'suggest_consultation'
  | 'switch_to_consultation'
  | 'open_estimate_card'
  | 'add_to_estimate_card'
  | 'tell_sent_to_artist'
  | 'send_estimate'
  | 'tell_consultation_needed'
  | 'tell_artist_declined'
  | 'remind_artist'
  | 'ask_slot'
  | 'offer_alternatives'
  | 'explain_slot_invalid'
  | 'send_slot_confirmation'
  | 'apologize_slot_taken'
  | 'soft_hold'
  | 'release_soft_hold'
  | 'open_approval_card'
  | 'withdraw_approval_card'
  | 'tell_checking_with_staff'
  | 'send_rejection_reason'
  | 'remind_staff'
  | 'create_held_appointment'
  | 'send_nudge';

type Move = MachineMove<BookingRequestMachineState, BookingRequestMachineFacts, BookingRequestMachineEffect>;

const customer = ['customer'] as const;
const staff = ['staff'] as const;
const timer = ['timer'] as const;

/**
 * Where the request goes once the artist is settled: details for a tattoo, the slot for a consultation.
 * Details the customer already gave are not asked again (R3): a big piece goes to a consultation, complete
 * details go straight to the artist.
 */
const afterArtist: readonly Move[] = [
  { to: 'choosing_slot', guard: (f) => f.kind === 'session' && f.bigPiece, actors: customer, effects: ['switch_to_consultation', 'ask_slot'] },
  { to: 'awaiting_estimate', guard: (f) => f.kind === 'session' && f.detailsComplete, actors: customer, effects: ['open_estimate_card', 'tell_sent_to_artist'] },
  { to: 'collecting_details', guard: (f) => f.kind === 'session', actors: customer, effects: ['ask_missing_details'] },
  { to: 'choosing_slot', actors: customer, effects: ['ask_slot'] },
];

const toConsultation: Move = { to: 'choosing_slot', actors: customer, effects: ['switch_to_consultation', 'ask_slot'] };
const otherArtist: Move = { to: 'choosing_artist', actors: customer, effects: ['list_artists'] };
const cancel: Move = { to: 'cancelled', actors: customer };
/** BC-193: before the artist was asked anything, the estimate staff send from a project takes the place of the request. */
const cancelOrReplace: Move = { to: 'cancelled', actors: ['customer', 'staff'] };
/** States that wait for the customer: one nudge after quiet hours, then abandoned. */
const quietIn = (s: BookingRequestMachineState) => ({
  nudge_due: [{ to: s, actors: timer, effects: ['send_nudge'] }] as readonly Move[],
  abandon_due: [{ to: 'abandoned', actors: timer }] as readonly Move[],
});

export const bookingRequestMachine = defineMachine<
  BookingRequestMachineState,
  BookingRequestMachineEvent,
  BookingRequestMachineFacts,
  BookingRequestMachineEffect
>({
  name: 'booking_request',
  states: [
    'choosing_kind',
    'choosing_artist',
    'collecting_details',
    'awaiting_estimate',
    'choosing_slot',
    'confirming_slot',
    'awaiting_staff',
    'approved',
    'cancelled',
    'abandoned',
  ],
  initial: ['choosing_kind'],
  final: ['approved', 'cancelled', 'abandoned'],
  on: {
    choosing_kind: {
      // BC-083 (Roee, 2026-12-20): a tattoo asks for its details before the artists are shown. A consultation, a big piece
      // and details already given go straight to the artist list.
      // R12 (Roee, 2026-12-14): with one artist too, the customer sees the work and says whether it suits.
      kind_chosen: [
        { to: 'choosing_artist', guard: (f) => f.kind !== 'session' || f.bigPiece || f.detailsComplete, actors: customer, effects: ['list_artists'] },
        { to: 'collecting_details', actors: customer, effects: ['ask_missing_details'] },
      ],
      cancelled: [cancelOrReplace],
      ...quietIn('choosing_kind'),
    },
    choosing_artist: {
      artist_chosen: [{ to: 'choosing_artist', guard: (f) => f.artistAway, actors: customer, effects: ['ask_artist_return_ok'] }, ...afterArtist],
      artist_return_accepted: afterArtist,
      cancelled: [cancelOrReplace],
      ...quietIn('choosing_artist'),
    },
    collecting_details: {
      // The artist comes after the details: complete details, or a big piece (a consultation), lead to the artist list.
      details_given: [
        { to: 'choosing_artist', guard: (f) => f.bigPiece, actors: customer, effects: ['switch_to_consultation', 'list_artists'] },
        { to: 'choosing_artist', guard: (f) => f.detailsComplete, actors: customer, effects: ['list_artists'] },
        { to: 'collecting_details', guard: (f) => f.vagueAfterFollowUp, actors: customer, effects: ['suggest_consultation'] },
        { to: 'collecting_details', actors: customer, effects: ['ask_missing_details'] },
      ],
      // No artist was chosen yet: the consultation goes on to the artist list (a known artist is taken right after).
      consultation_accepted: [{ to: 'choosing_artist', actors: customer, effects: ['list_artists'] }],
      other_artist_requested: [otherArtist],
      cancelled: [cancelOrReplace],
      ...quietIn('collecting_details'),
    },
    awaiting_estimate: {
      staff_estimated: [{ to: 'choosing_slot', actors: staff, effects: ['send_estimate', 'ask_slot'] }],
      staff_needs_consultation: [{ to: 'choosing_slot', actors: staff, effects: ['switch_to_consultation', 'tell_consultation_needed', 'ask_slot'] }],
      staff_declined: [{ to: 'choosing_artist', actors: staff, effects: ['tell_artist_declined', 'list_artists'] }],
      estimate_reminder_due: [{ to: 'awaiting_estimate', actors: timer, effects: ['remind_artist'] }],
      details_added: [{ to: 'awaiting_estimate', actors: customer, effects: ['add_to_estimate_card'] }],
      consultation_accepted: [toConsultation],
      other_artist_requested: [otherArtist],
      cancelled: [cancel],
    },
    choosing_slot: {
      slot_proposed: [
        { to: 'confirming_slot', guard: (f) => f.slotCheck === 'ok', actors: customer, effects: ['send_slot_confirmation'] },
        { to: 'choosing_slot', guard: (f) => f.slotCheck === 'taken', actors: customer, effects: ['offer_alternatives'] },
        { to: 'choosing_slot', actors: customer, effects: ['explain_slot_invalid'] },
      ],
      consultation_accepted: [toConsultation],
      other_artist_requested: [otherArtist],
      cancelled: [cancel],
      ...quietIn('choosing_slot'),
    },
    confirming_slot: {
      slot_confirmed: [
        { to: 'choosing_slot', guard: (f) => f.slotCheck !== 'ok', actors: customer, effects: ['apologize_slot_taken', 'offer_alternatives'] },
        { to: 'awaiting_staff', guard: (f) => f.staffApproval, actors: customer, effects: ['soft_hold', 'open_approval_card', 'tell_checking_with_staff'] },
        { to: 'approved', actors: customer, effects: ['create_held_appointment'] },
      ],
      slot_change_requested: [{ to: 'choosing_slot', actors: customer, effects: ['ask_slot'] }],
      other_artist_requested: [otherArtist],
      cancelled: [cancel],
      ...quietIn('confirming_slot'),
    },
    awaiting_staff: {
      staff_approved: [{ to: 'approved', actors: staff, effects: ['release_soft_hold', 'create_held_appointment'] }],
      staff_proposed_slot: [{ to: 'confirming_slot', actors: staff, effects: ['release_soft_hold', 'send_slot_confirmation'] }],
      staff_rejected: [{ to: 'choosing_slot', actors: staff, effects: ['release_soft_hold', 'send_rejection_reason', 'ask_slot'] }],
      slot_taken_by_staff: [{ to: 'choosing_slot', actors: ['system'], effects: ['release_soft_hold', 'apologize_slot_taken', 'offer_alternatives'] }],
      staff_reminder_due: [{ to: 'awaiting_staff', actors: timer, effects: ['remind_staff'] }],
      slot_change_requested: [{ to: 'choosing_slot', actors: customer, effects: ['release_soft_hold', 'withdraw_approval_card', 'ask_slot'] }],
      other_artist_requested: [{ ...otherArtist, effects: ['release_soft_hold', 'withdraw_approval_card', 'list_artists'] }],
      cancelled: [{ ...cancel, effects: ['release_soft_hold', 'withdraw_approval_card'] }],
    },
  },
});
