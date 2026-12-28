import type { FaqLocation } from '../../../../domain/faq/faq.dto.js';
import type { AppointmentMachineEvent, AppointmentMachineState } from '../../../../domain/appointments/machine/machine.rules.js';
import type { BookingRequestDetails } from '../../../../domain/booking-requests/booking-requests.rules.js';
import type { BookingRequestMachineEvent, BookingRequestMachineState } from '../../../../domain/booking-requests/machine/machine.rules.js';
import type { BotQuestion, BotQuestionKind, QuickAnswer } from '../../../../domain/conversations/bot-question/bot-question.rules.js';
import type { EngineStep } from '../../booking-engine.rules.js';
import type { CaughtUp } from '../../interpret/catch-up.rules.js';
import type { Interpretation } from '../../interpret/interpretation.rules.js';
import type { Probe } from '../../slots/probe.rules.js';
import type { SlotCheck } from '../../slots/slot.rules.js';

// What a customer turn is decided from, the decisions there are, and what a turn did.

export type Focus =
  | { entity: 'booking_request'; id: string; state: BookingRequestMachineState }
  | { entity: 'appointment'; id: string; state: AppointmentMachineState }
  | null;

export interface FocusCandidates {
  /** The customer's open booking request, if any (at most one, by the partial unique index). */
  openRequest: { id: string; state: BookingRequestMachineState } | null;
  /** The customer's live appointments (held or confirmed), soonest first. */
  appointments: { id: string; state: AppointmentMachineState; start: Date }[];
}

export type Reply =
  /** The interpreter was not sure: ask the open question again, phrased differently. */
  | 'ask_again'
  /** A question: the FAQ table, else free phrasing behind the output guard (X6, X7). */
  | 'answer'
  | 'greeting'
  | 'still_checking'
  | 'waiting_for_artist'
  | 'unknown_artist'
  | 'cancel_kept'
  /** A payment proof waits for staff: never say it went through (D4). */
  | 'proof_in_review'
  /** A photo with no text: kept as a reference (R17). */
  | 'reference_saved'
  /** A held appointment's form is not signed: no other question is answered until it is (A2, the gate). */
  | 'sign_form_first'
  /** "I signed" while no form arrived (H3). */
  | 'form_not_received'
  /** B-74: the person being tattooed fills the form from the forwarded link. */
  | 'form_by_other'
  /** No open request or appointment and nothing to start: introduce the studio and offer to book. */
  | 'offer_booking'
  /** Already on the waitlist: their current place in line (W2). */
  | 'waitlist_place'
  /** "Am I talking to a bot?": honestly, the studio's automated assistant (D3). */
  | 'about_bot'
  /** Cancel or move with nothing booked on this number (B7). */
  | 'no_appointment'
  /** "I paid" with no deposit waiting for it: staff are told to look (E6). */
  | 'payment_noted'
  | 'no_deposit_due'
  /** A picture with nothing open: thanks, and what would they like to book (E5). */
  | 'picture_first'
  /** BC-180: "how much?" while the details are missing: they are what an estimate needs. */
  | 'price_first'
  /** Bargaining: the price is the artist's, said from the facts, never a discount (B-51). */
  | 'haggle'
  /** "רגע אני בודקת": no pressure, the open question stays open (B-79). */
  | 'hold_on'
  /** No to "would you like to set an appointment?": the request stays open, and nothing more is asked (BC-183). */
  | 'not_now'
  /** "לא לא טעות": nothing changed (B-80). */
  | 'undo'
  /** Thanks with nothing else: a short warm answer, never a handoff. */
  | 'thanks';

export type RequestData = {
  kind?: 'consultation' | 'session';
  artistId?: string;
  /** "Doesn't matter": a consultation takes the artist of the slot chosen (R10), staff assign one for a tattoo (R11). */
  anyArtist?: boolean;
  details?: Partial<Pick<BookingRequestDetails, 'description' | 'placement' | 'size' | 'style'>>;
  bigPiece?: boolean;
  /** A day or hour said before the request asks for a slot: kept on the request and checked when it does (spec 01 §1). */
  slotText?: string;
  /** B-44: "no, I want an estimate" to the details or the consultation suggestion. */
  insistEstimate?: boolean;
};

/** What changes in a booked tattoo. */
export type TattooChange = NonNullable<BotQuestion['change']>;

export type TurnDecision =
  /** `participant`: the request is for that person (B-28); `alsoFor`: a second request opens for them, taken after this one. */
  | { do: 'start_request'; data: RequestData; slotText: string | null; participant?: string; alsoFor?: string }
  /** B-28: one more person to book for while a request is open: their request waits until the open one goes to staff. */
  | { do: 'add_participant'; participant: string; data: RequestData }
  /** R4: the next session of an open project, with its artist, straight to choosing the slot. */
  | { do: 'start_next_session'; projectId: string }
  /** R50: a new request that starts from the choices of an abandoned one. */
  | { do: 'resume_request'; fromId: string }
  /** `picture`: the customer sent a picture with nothing else to act on, and hears that it was kept (BC-189). */
  | { do: 'request_event'; id: string; event: BookingRequestMachineEvent; data: RequestData; slotText?: string; agreed?: boolean; picture?: boolean }
  /** In choosing_slot: the code checks the slot, then sends `slot_proposed` with its verdict. `agreed`: see TurnInput. */
  | { do: 'check_slot'; id: string; text: string | null; start: string | null; agreed?: boolean }
  /** `slotText`: the new time of a move, checked in the same turn. */
  | { do: 'appointment_event'; id: string; event: AppointmentMachineEvent; slotText?: string }
  /** BC-175: the customer changes the tattoo of an appointment that is booked. `said`: their own words, for a change with no details in it. */
  | ({ do: 'change_details'; id: string } & TattooChange)
  /** BC-199: the artist staff gave the appointment to suits the customer. */
  | { do: 'artist_change_ok'; id: string }
  /** `slotText`: the new time already said, kept with the question until the move goes on. */
  | { do: 'ask'; kind: BotQuestionKind; targetId: string | null; purpose?: 'cancel' | 'reschedule'; slotText?: string; change?: TattooChange }
  /** `thenBook`: the reply ends by asking whether to set an appointment; `slotText` is the day offered before it. */
  | { do: 'reply'; reply: Reply; appointmentId?: string; waitlistId?: string; thenBook?: { slotText?: string } }
  /** Waits for a taken slot (R35, with the appointment they hold) or for a window like it (R36, W1). */
  | { do: 'join_waitlist'; start: string; artistId?: string }
  | { do: 'waitlist_event'; id: string; event: 'accepted' | 'declined' | 'left' }
  | { do: 'handoff'; reason: 'unclear' | 'wants_human' | 'medical' | 'complaint' | 'minor' | 'offensive' | 'language' | 'other_person' | 'artist_change' }
  /** A file while a deposit is open: a possible proof for staff; the bot never judges it (D1). */
  | { do: 'proof'; depositId: string; /** B-62: "I paid" with no file, for staff to check. */ claimed?: boolean }
  /** Not a customer turn: staff or a timer moved a machine, and only its effects are said. Never returned by `decideTurn`. */
  | { do: 'external' };

export interface TurnInput {
  focus: Focus;
  /** Live appointments, for "which one?" when the customer cancels or moves and has more than one. */
  appointments: { id: string; state: AppointmentMachineState; start?: Date; participant?: string | null }[];
  question: BotQuestion | null;
  /** A bare answer to the open question, read without the model. */
  quick: QuickAnswer | null;
  reading: Interpretation;
  /** Low-confidence readings in a row before this one. */
  unclearStreak: number;
  artists: { id: string; name: string }[];
  /** Files the customer sent with this turn. */
  media: number;
  /** The customer sent inspiration pictures and was asked the one follow-up question: whatever the answer, the artist estimates. */
  inspiredFollowUp?: boolean;
  /** The text of the turn is empty: only files came. */
  textless: boolean;
  /** The message itself. */
  text?: string;
  /** The deposit of the focused appointment, if any. */
  deposit: { id: string; state: string } | null;
  /** The focused appointment waits for its health form. */
  formPending?: boolean;
  /** A project of the customer that waits for its next session to be booked (R4). */
  openProject?: { id: string } | null;
  /** The studio cancelled one of the customer's appointments lately: not wanting another time goes to staff (A20). */
  studioCancelled?: boolean;
  /** The customer's last request, abandoned not long ago, with choices worth keeping (R50). */
  abandoned?: { id: string } | null;
  /** The customer's entry still waiting or offered a slot. */
  waitlist?: { id: string } | null;
  /** The slot a waitlist request is about: the time the customer named, else the taken one they had asked for. */
  wanted?: string | null;
  /** The appointment the open request would move: cancelling during a move is about that appointment (B3). */
  replaces?: string | null;
  /** The message is written in another language than Hebrew (D9). */
  foreign?: boolean;
  /** An artist whose name is in the message, when the reading gave none ("אמרתי רועי"). */
  textArtist?: string | null;
  /** B-28: the customer's open requests, one for each person: null for the customer, else the participant as said. */
  openRequests?: { id: string; participant: string | null }[];
  /** BC-084: staff wrote last (a yes or no answers them); the customer said yes to the time staff offered. */
  staffSpokeLast?: boolean;
  agreedSlot?: boolean;
}

export interface TurnResult {
  turnId: string;
  decision: TurnDecision;
  /** What the machines did; their effects are what the responder says. */
  steps: EngineStep[];
  /** The slot check of this turn, when there was one (its problem and alternatives are said to the customer). */
  slot: SlotCheck | null;
  /** What the bot now waits for; the responder ends its message with it. */
  question: BotQuestion | null;
  /** The studio's own answer when the interpreter matched a FAQ entry; it goes out as written (X6). */
  faqAnswer: string | null;
  /** BC-178: the place an answered FAQ entry sends as a pin. */
  pin?: FaqLocation | null;
  reading: Interpretation | null;
  /** The customer named a slot that could not be offered: not understood, or a day with nothing free (never silent). */
  slotNote?: { kind: 'unclear'; said?: string } | { kind: 'which_day' } | { kind: 'part_full'; day: string } | { kind: 'day_full'; day: string | null; why?: string; lastDay?: string; note?: string | null } | null;
  /** B-28: the bot moved on to the next person's request (null: the customer's own); its question is `question`. */
  movedOnTo?: string | null;
  /** BC-084: what the bot took from the conversation staff held, for staff to see. */
  caughtUp?: CaughtUp;
  /** B4: the slots offered are on a day the customer named earlier, as these words say it. */
  askedBefore?: string | null;
  /** BC-085: the calendar question asked before the slot stage, answered. */
  probe?: Probe | null;
}
