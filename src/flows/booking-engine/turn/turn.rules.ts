import type { CaughtUp } from '../interpret/catch-up.rules.js';
import type { AppointmentMachineEvent, AppointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import type { BookingRequestMachineEvent, BookingRequestMachineState } from '../../../domain/booking-requests/machine/machine.rules.js';
import type { BookingRequestDetails } from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BotQuestion, BotQuestionKind, QuickAnswer } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import type { EngineStep } from '../booking-engine.rules.js';
import type { Interpretation } from '../interpret/interpretation.rules.js';
import type { SlotCheck } from '../slots/slot.rules.js';
import { appointmentByWords, artistByName } from './words.rules.js';

// docs/bot-spec README: the model only reads the message; these rules decide what the engine does with
// it. Every action targets one entity by id (rule 3); anything unclear is asked again, and a second
// unclear reading in a row goes to staff (X9).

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

/** What the conversation is about now: the open request, else a held appointment, else the next confirmed one. */
export function pickFocus(c: FocusCandidates): Focus {
  if (c.openRequest) return { entity: 'booking_request', ...c.openRequest };
  const held = c.appointments.find((a) => a.state === 'held');
  const next = held ?? c.appointments.find((a) => a.state === 'confirmed');
  return next ? { entity: 'appointment', id: next.id, state: next.state } : null;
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
  /** Bargaining: the price is the artist's, said from the facts, never a discount (B-51). */
  | 'haggle'
  /** "רגע אני בודקת": no pressure, the open question stays open (B-79). */
  | 'hold_on'
  /** "לא לא טעות": nothing changed (B-80). */
  | 'undo'
  /** Thanks with nothing else: a short warm answer, never a handoff. */
  | 'thanks';

export type RequestData = {
  kind?: 'consultation' | 'session';
  artistId?: string;
  /** "Doesn't matter": a consultation takes the artist of the slot chosen (R10), staff assign one for a tattoo (R11). */
  anyArtist?: boolean;
  details?: Partial<Pick<BookingRequestDetails, 'description' | 'placement' | 'size'>>;
  bigPiece?: boolean;
  /** A day or hour said before the request asks for a slot: kept on the request and checked when it does (spec 01 §1). */
  slotText?: string;
  /** B-44: "no, I want an estimate" to the details or the consultation suggestion. */
  insistEstimate?: boolean;
};

export type TurnDecision =
  /** `participant`: the request is for that person (B-28); `alsoFor`: a second request opens for them, taken after this one. */
  | { do: 'start_request'; data: RequestData; slotText: string | null; participant?: string; alsoFor?: string }
  /** B-28: one more person to book for while a request is open: their request waits until the open one goes to staff. */
  | { do: 'add_participant'; participant: string; data: RequestData }
  /** R4: the next session of an open project, with its artist, straight to choosing the slot. */
  | { do: 'start_next_session'; projectId: string }
  /** R50: a new request that starts from the choices of an abandoned one. */
  | { do: 'resume_request'; fromId: string }
  | { do: 'request_event'; id: string; event: BookingRequestMachineEvent; data: RequestData; slotText?: string; agreed?: boolean }
  /** In choosing_slot: the code checks the slot, then sends `slot_proposed` with its verdict. `agreed`: see TurnInput. */
  | { do: 'check_slot'; id: string; text: string | null; start: string | null; agreed?: boolean }
  | { do: 'appointment_event'; id: string; event: AppointmentMachineEvent }
  | { do: 'ask'; kind: BotQuestionKind; targetId: string | null; purpose?: 'cancel' | 'reschedule' }
  | { do: 'reply'; reply: Reply; appointmentId?: string; waitlistId?: string }
  /** Waits for a taken slot (R35, with the appointment they hold) or for a window like it (R36, W1). */
  | { do: 'join_waitlist'; start: string }
  | { do: 'waitlist_event'; id: string; event: 'accepted' | 'declined' | 'left' }
  | { do: 'handoff'; reason: 'unclear' | 'wants_human' | 'medical' | 'complaint' | 'minor' | 'offensive' | 'language' | 'other_person' }
  /** A file while a deposit is open: a possible proof for staff; the bot never judges it (D1). */
  | { do: 'proof'; depositId: string; /** B-62: "I paid" with no file, for staff to check. */ claimed?: boolean }
  /** Not a customer turn: staff or a timer moved a machine, and only its effects are said. Never returned by `decideTurn`. */
  | { do: 'external' };

export interface TurnInput {
  focus: Focus;
  /** Live appointments, for "which one?" when the customer cancels or moves and has more than one. */
  appointments: { id: string; state: AppointmentMachineState; start?: Date }[];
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
  /** B-28: who the open requests are for: null for the customer, else the participant as said. */
  participants?: (string | null)[];
  /** BC-084: staff wrote last (a yes or no answers them); the customer said yes to the time staff offered. */
  staffSpokeLast?: boolean;
  agreedSlot?: boolean;
}

/** The reason the app shows on a handed-over conversation (its staffReasonLabel). */
export const HANDOFF_REASON = {
  wants_human: 'customer_asked_for_human',
  medical: 'consultation_alert',
  unclear: 'unhandled_query',
  // B-82: a complaint, a foreign language and a medical question are each named for what they are.
  complaint: 'complaint',
  minor: 'consultation_alert',
  offensive: 'unhandled_query',
  language: 'foreign_language',
  other_person: 'customer_asked_for_human',
} as const;

/** What staff read on a handed-over conversation: why the bot stopped (every handoff must say it). */
export const HANDOFF_DETAILS = {
  wants_human: 'הלקוח ביקש לדבר עם בן אדם.',
  medical: 'הלקוח שאל או סיפר משהו רפואי, והבוט לא עונה על זה.',
  unclear: 'הבוט לא הצליח להבין מה הלקוח רוצה אחרי כמה ניסיונות.',
  complaint: 'הלקוח לא מרוצה ממשהו שקרה ורוצה תשומת לב אנושית.',
  minor: 'ייתכן שהלקוח מתחת לגיל 18. צריך לבדוק לפני שמתקדמים.',
  offensive: 'הלקוח כתב הודעה פוגענית או לא ראויה.',
  language: 'הלקוח כתב בשפה שהבוט לא עונה בה.',
  other_person: 'מי שכותב אומר שהוא לא הלקוח או שהוא מדבר בשם מישהו אחר.',
} as const satisfies Record<keyof typeof HANDOFF_REASON, string>;

/** Deposit states in which a file from the customer may be the proof. */
const OPEN_DEPOSIT = new Set(['awaiting_form', 'required', 'proof_received']);

/** The value of the "doesn't matter" option of the artist list, and the interpreter's word for it. */
export const ANY_ARTIST = 'any';

const BOOKING_INTENTS = new Set(['book', 'choose_kind', 'give_details', 'propose_slot', 'ask_availability', 'choose_artist']);

/** The words for the earliest free time: `ask_availability` with no time named offers the three earliest days (B-50). */
export const EARLIEST_WORDS = 'הכי מוקדם שיש';

/** Something in the reading the engine can act on, whatever the model thought of its own certainty (B-11). */
function actionable(r: Interpretation): boolean {
  return Boolean(r.slotText || r.option || r.artist || r.description || r.placement || r.size !== null || r.kind || r.bigPiece);
}

function dataOf(r: Interpretation): RequestData {
  const details: RequestData['details'] = {};
  if (r.description) details.description = r.description;
  if (r.placement) details.placement = r.placement;
  if (r.size !== null) details.size = r.size;
  return {
    ...(r.kind ? { kind: r.kind } : {}),
    ...(Object.keys(details).length ? { details } : {}),
    ...(r.bigPiece ? { bigPiece: true } : {}),
    ...(r.slotText ? { slotText: r.slotText } : {}),
  };
}

/**
 * B-27: what the customer said with the artist's name ("מאיה. גל קטן על הקרסול, 5 ס\"מ") goes with the choice:
 * the details, a big piece and the day. Without it the details were dropped and asked for again.
 */
function alongArtist(r: Interpretation): Omit<RequestData, 'kind'> {
  const { kind: _kind, ...rest } = dataOf(r);
  return rest;
}

/** An artist named before the bot asked for one (in the first message, with the kind) is taken, not asked again. */
function withArtist(data: RequestData, r: Interpretation, artists: TurnInput['artists']): RequestData {
  if (!r.artist) return data;
  if (r.artist.trim().toLowerCase() === ANY_ARTIST) return { ...data, anyArtist: true };
  const artistId = artistByName(artists, r.artist);
  return artistId ? { ...data, artistId } : data;
}

/** The value of the option the customer picked, by a bare answer or by the interpreter's number. */
function pickedOption(input: TurnInput): string | null {
  if (input.quick?.kind === 'option') return input.quick.value;
  const n = input.reading.intent === 'choose_option' ? input.reading.option : null;
  return n && input.question && n <= input.question.options.length ? input.question.options[n - 1]!.value : null;
}

function saidYes(input: TurnInput): boolean {
  return input.quick?.kind === 'yes' || (input.quick === null && input.reading.intent === 'confirm' && input.reading.confidence === 'high');
}

function saidNo(input: TurnInput): boolean {
  return input.quick?.kind === 'no' || (input.quick === null && input.reading.intent === 'decline' && input.reading.confidence === 'high');
}

export function decideTurn(input: TurnInput): TurnDecision {
  const { reading: r, question: q } = input;
  const f = input.focus;

  // A file while a deposit is open goes to staff as a possible proof (D1, D3), unless the customer says it is
  // an inspiration picture; a file never signs the form (H2).
  if (input.media > 0 && input.deposit && OPEN_DEPOSIT.has(input.deposit.state) && r.intent !== 'give_details') return { do: 'proof', depositId: input.deposit.id };
  if (input.media > 0 && input.textless) return { do: 'reply', reply: f ? 'reference_saved' : 'picture_first' };
  // A photo with a caption that asks nothing ("הנה תמונת השראה") is a reference too, not something to ask again.
  if (input.media > 0 && (r.confidence === 'low' || r.intent === 'other' || r.intent === 'greeting'))
    return { do: 'reply', reply: f ? 'reference_saved' : 'picture_first' };
  // A bare answer to the open question ("2", "כן") is read without the model.
  if (q && input.quick) return answerTo(input, q);
  if (input.foreign) return { do: 'handoff', reason: 'language' };

  // B-74: "the tattoo is for my daughter, I'll send her the link": the form waiting is hers to fill; the link is given again.
  if (r.intent === 'other_person' && input.formPending && f?.entity === 'appointment') return { do: 'reply', reply: 'form_by_other', appointmentId: f.id };
  // Safety first (prompts/interpreter.md): these go to a person whatever else is open.
  if (r.intent === 'complaint' || r.intent === 'minor' || r.intent === 'offensive') return { do: 'handoff', reason: r.intent };
  const forOther = forParticipant(input);
  if (forOther) return forOther;
  if (r.intent === 'other_person') return { do: 'handoff', reason: 'other_person' };
  if (r.intent === 'wants_human') return { do: 'handoff', reason: 'wants_human' };
  if (r.intent === 'medical') return { do: 'handoff', reason: 'medical' };
  if (r.intent === 'about_bot') return { do: 'reply', reply: 'about_bot' };

  // B-11: "low" is only a signal. A reading with something to act on goes on; only an empty one is asked again.
  const namesArtist = f?.entity === 'booking_request' && f.state === 'choosing_artist' && Boolean(input.textArtist);
  if (r.confidence === 'low' && !actionable(r) && !namesArtist && !(input.inspiredFollowUp && f?.entity === 'booking_request' && f.state === 'collecting_details') && !['faq', 'question', 'greeting', 'thanks', 'hold_on', 'status'].includes(r.intent))
    return input.unclearStreak >= 1 ? { do: 'handoff', reason: 'unclear' } : { do: 'reply', reply: 'ask_again' };

  // Conversation moves that change nothing (B-79, B-80).
  if (r.intent === 'hold_on') return { do: 'reply', reply: 'hold_on' };
  if (r.intent === 'undo') return q?.kind === 'confirm_cancel' ? answerTo({ ...input, reading: { ...r, intent: 'decline', confidence: 'high' } }, q) : { do: 'reply', reply: 'undo' };
  if (r.intent === 'thanks' && !actionable(r)) return { do: 'reply', reply: 'thanks' };

  // B-25: "כן, תכניסו אותי לרשימה" is about the waiting list, not a yes to the slot question.
  if (r.intent === 'leave_waitlist' && input.waitlist) return { do: 'waitlist_event', id: input.waitlist.id, event: 'left' };
  if (r.intent === 'waitlist') {
    if (input.waitlist) return { do: 'reply', reply: 'waitlist_place', waitlistId: input.waitlist.id };
    return input.wanted ? { do: 'join_waitlist', start: input.wanted } : { do: 'reply', reply: 'ask_again' };
  }
  if (r.intent === 'paid' && f?.entity !== 'appointment') return { do: 'reply', reply: input.deposit?.state === 'proof_received' ? 'proof_in_review' : 'payment_noted' };

  // B-23, B-69: "בטל את של שישי" names the appointment, even with another one or an open request.
  const named = ['cancel', 'reschedule', 'cant_come'].includes(r.intent) ? appointmentByWords(input.appointments, r.slotText ?? r.question) : null;
  if (named && !(f?.entity === 'booking_request' && input.replaces === named && r.intent !== 'cancel')) return forAppointment(input, named, input.appointments.find((a) => a.id === named)!.state);

  if (q && (pickedOption(input) || (!input.staffSpokeLast && (saidYes(input) || saidNo(input))))) return answerTo(input, q);
  const gated = f?.entity === 'appointment' && f.state === 'held' && input.formPending ? f.id : null;
  if (r.intent === 'status') return statusReply(input);
  if (r.intent === 'haggle') return { do: 'reply', reply: 'haggle' };
  if (r.intent === 'faq' || r.intent === 'question')
    return gated && !r.faq ? { do: 'reply', reply: 'sign_form_first', appointmentId: gated } : { do: 'reply', reply: 'answer' };
  if (r.intent === 'signed' && gated) return { do: 'reply', reply: 'form_not_received', appointmentId: gated };

  if (f?.entity === 'booking_request' && r.intent === 'cancel' && input.studioCancelled) return { do: 'handoff', reason: 'wants_human' };
  if (f?.entity === 'booking_request') return forRequest(input, f.id, f.state);
  if ((r.intent === 'cancel' || r.intent === 'reschedule') && input.appointments.length > 1)
    return { do: 'ask', kind: 'choose_target', targetId: null, purpose: r.intent };
  if (f?.entity === 'appointment') return forAppointment(input, f.id, f.state);
  if (r.intent === 'cancel' || r.intent === 'reschedule' || r.intent === 'cant_come') return { do: 'reply', reply: 'no_appointment' };
  if (r.intent === 'withdraw') return { do: 'reply', reply: 'thanks' };
  if (BOOKING_INTENTS.has(r.intent) || (r.intent === 'thanks' && actionable(r))) {
    // R4: a returning customer with an open project is offered its next session first, unless they asked for a consultation.
    if (input.openProject && r.kind !== 'consultation') return { do: 'ask', kind: 'next_session', targetId: input.openProject.id };
    if (input.abandoned) return { do: 'ask', kind: 'resume_request', targetId: input.abandoned.id };
    return { do: 'start_request', data: withArtist(dataOf(r), r, input.artists), slotText: r.slotText };
  }
  if (r.intent === 'greeting' && input.abandoned) return { do: 'ask', kind: 'resume_request', targetId: input.abandoned.id };
  return { do: 'reply', reply: r.intent === 'greeting' ? 'greeting' : 'offer_booking' };
}

/**
 * B-28: a booking for one other person ("בשביל הבן שלי", "גם לחבר שלי") is a request of its own. With nothing open it
 * starts (for both, one after the other, when the customer wants one too); with a request open it waits its turn. A
 * person already being booked for goes on as usual.
 */
function forParticipant(input: TurnInput): TurnDecision | null {
  const r = input.reading;
  const who = r.participant?.trim();
  if (!who || (input.participants ?? []).includes(who)) return null;
  const data = withArtist(dataOf(r), r, input.artists);
  if (input.focus?.entity === 'booking_request') return { do: 'add_participant', participant: who, data };
  return r.withSelf ? { do: 'start_request', data, slotText: r.slotText, alsoFor: who } : { do: 'start_request', data, slotText: r.slotText, participant: who };
}

/** B-07: "נו, אישרו?" is answered from what is in progress, never by promising to check. */
function statusReply(input: TurnInput): TurnDecision {
  const f = input.focus;
  if (f?.entity === 'booking_request' && f.state === 'awaiting_estimate') return { do: 'reply', reply: 'waiting_for_artist' };
  if (f?.entity === 'booking_request' && f.state === 'awaiting_staff') return { do: 'reply', reply: 'still_checking' };
  if (input.deposit?.state === 'proof_received') return { do: 'reply', reply: 'proof_in_review' };
  if (input.waitlist) return { do: 'reply', reply: 'waitlist_place', waitlistId: input.waitlist.id };
  return { do: 'reply', reply: 'answer' };
}

/** The customer answered the bot's open question, by number or yes/no. */
function answerTo(input: TurnInput, q: BotQuestion): TurnDecision {
  const value = pickedOption(input);
  const id = q.target?.id ?? '';
  switch (q.kind) {
    case 'choose_kind':
      return value === 'consultation' || value === 'session'
        ? { do: 'request_event', id, event: 'kind_chosen', data: { kind: value } }
        : { do: 'reply', reply: 'ask_again' };
    case 'choose_artist':
      // R12: one artist offered: yes takes him, no goes to staff.
      if (!value && q.options.length === 1 && saidYes(input)) return { do: 'request_event', id, event: 'artist_chosen', data: { ...alongArtist(input.reading), artistId: q.options[0]!.value } };
      if (!value && q.options.length === 1 && saidNo(input)) return { do: 'handoff', reason: 'unclear' };
      if (value === ANY_ARTIST) return { do: 'request_event', id, event: 'artist_chosen', data: { ...alongArtist(input.reading), anyArtist: true } };
      return value ? { do: 'request_event', id, event: 'artist_chosen', data: { ...alongArtist(input.reading), artistId: value } } : { do: 'reply', reply: 'ask_again' };
    case 'choose_slot':
      return value ? { do: 'check_slot', id, text: null, start: value } : { do: 'reply', reply: 'ask_again' };
    case 'choose_target': {
      const [, picked] = (value ?? '').split(':');
      const targetId = picked ?? appointmentByWords(input.appointments, input.reading.slotText);
      if (!targetId) return { do: 'reply', reply: 'ask_again' };
      return { do: 'ask', kind: 'confirm_cancel', targetId, purpose: q.purpose ?? 'cancel' };
    }
    case 'confirm_slot':
      if (saidYes(input)) return { do: 'request_event', id, event: 'slot_confirmed', data: {} };
      if (saidNo(input)) return { do: 'request_event', id, event: 'slot_change_requested', data: {} };
      return { do: 'reply', reply: 'ask_again' };
    case 'confirm_cancel':
      if (saidYes(input)) {
        if (q.purpose !== 'reschedule') return { do: 'appointment_event', id, event: 'cancel_confirmed' };
        // A held appointment is still free to move: it goes back to a request; a confirmed one opens a reschedule.
        const held = input.appointments.find((a) => a.id === id)?.state === 'held';
        return { do: 'appointment_event', id, event: held ? 'change_requested' : 'reschedule_requested' };
      }
      // B3: no to cancelling the appointment being moved keeps it, and the move is dropped (A16).
      if (saidNo(input) && input.replaces === id && input.focus?.entity === 'booking_request')
        return { do: 'request_event', id: input.focus.id, event: 'cancelled', data: {} };
      if (saidNo(input)) return { do: 'reply', reply: 'cancel_kept' };
      return { do: 'reply', reply: 'ask_again' };
    case 'cancel_or_move': {
      const purpose = value === 'cancel' || value === 'reschedule' ? value : null;
      return purpose ? { do: 'ask', kind: 'confirm_cancel', targetId: id, purpose } : { do: 'reply', reply: 'ask_again' };
    }
    case 'waitlist_offer':
      if (saidYes(input)) return { do: 'waitlist_event', id, event: 'accepted' };
      if (saidNo(input)) return { do: 'waitlist_event', id, event: 'declined' };
      return { do: 'reply', reply: 'ask_again' };
    case 'next_session':
      if (saidYes(input)) return { do: 'start_next_session', projectId: id };
      // B-47: "לא, משהו חדש: ורד על היד" keeps what they said about the new piece.
      if (saidNo(input)) return { do: 'start_request', data: withArtist(dataOf(input.reading), input.reading, input.artists), slotText: input.reading.slotText };
      return { do: 'reply', reply: 'ask_again' };
    case 'resume_request':
      if (saidYes(input)) return { do: 'resume_request', fromId: id };
      if (saidNo(input)) return { do: 'start_request', data: withArtist(dataOf(input.reading), input.reading, input.artists), slotText: input.reading.slotText };
      return { do: 'reply', reply: 'ask_again' };
    case 'artist_return':
      if (saidYes(input)) return { do: 'request_event', id, event: 'artist_return_accepted', data: {} };
      if (saidNo(input)) return { do: 'ask', kind: 'choose_artist', targetId: id };
      return { do: 'reply', reply: 'ask_again' };
  }
}

function forRequest(input: TurnInput, id: string, state: BookingRequestMachineState): TurnDecision {
  const r = input.reading;
  const data = dataOf(r);
  const keep = alongArtist(r);
  const ev = (event: BookingRequestMachineEvent, d: RequestData = {}, slotText?: string): TurnDecision => ({
    do: 'request_event',
    id,
    event,
    data: d,
    ...(slotText ? { slotText } : {}),
  });
  // B3 of the live test: "cancel" while moving an appointment means the appointment, asked to confirm first.
  if (r.intent === 'cancel') return input.replaces ? { do: 'ask', kind: 'confirm_cancel', targetId: input.replaces, purpose: 'cancel' } : ev('cancelled');
  // B-52: "לא אז עזוב, תודה" drops the open request; while moving an appointment it drops the move and keeps the appointment.
  if (r.intent === 'withdraw') return ev('cancelled');
  // B-26: a new artist named mid-way is taken, not asked for again.
  const named = r.artist && r.artist.trim().toLowerCase() !== ANY_ARTIST ? artistByName(input.artists, r.artist) : null;
  if ((r.intent === 'other_artist' || (r.intent === 'choose_artist' && named)) && state !== 'choosing_kind' && state !== 'choosing_artist')
    return ev('other_artist_requested', named ? { artistId: named } : r.artist?.trim().toLowerCase() === ANY_ARTIST ? { anyArtist: true } : {});
  if (r.intent === 'accept_consultation' && ['collecting_details', 'awaiting_estimate', 'choosing_slot'].includes(state))
    return ev('consultation_accepted', { kind: 'consultation' });

  switch (state) {
    case 'choosing_kind':
      return r.kind ? ev('kind_chosen', withArtist(data, r, input.artists)) : { do: 'ask', kind: 'choose_kind', targetId: id };
    case 'choosing_artist': {
      if (!r.artist && input.textArtist) return ev('artist_chosen', { artistId: input.textArtist, ...keep });
      if (!r.artist && input.artists.length === 1) {
        if (saidYes(input)) return ev('artist_chosen', { artistId: input.artists[0]!.id, ...keep });
        if (saidNo(input)) return { do: 'handoff', reason: 'unclear' };
      }
      if (!r.artist) return { do: 'ask', kind: 'choose_artist', targetId: id };
      if (r.artist.trim().toLowerCase() === ANY_ARTIST) return ev('artist_chosen', { anyArtist: true, ...keep });
      const artistId = artistByName(input.artists, r.artist);
      return artistId ? ev('artist_chosen', { artistId, ...keep }) : { do: 'reply', reply: 'unknown_artist' };
    }
    case 'collecting_details':
      // B-44: "no" to the consultation suggested after the follow-up goes on to the artist's estimate without the size.
      if (saidNo(input) || r.intent === 'decline') return ev('details_given', { ...data, insistEstimate: true });
      // "Don't know the size" is an answer too: once after the follow-up it turns to a consultation (R14).
      return data.details || data.bigPiece || r.intent === 'give_details' || input.inspiredFollowUp ? ev('details_given', data) : { do: 'reply', reply: 'ask_again' };
    case 'awaiting_estimate':
      return data.details || data.bigPiece ? ev('details_added', data) : { do: 'reply', reply: 'waiting_for_artist' };
    case 'choosing_slot': {
      const text = r.slotText ?? (r.intent === 'ask_availability' || r.intent === 'book' ? EARLIEST_WORDS : null);
      return text ? { do: 'check_slot', id, text, start: null, ...(input.agreedSlot && r.slotText ? { agreed: true } : {}) } : { do: 'reply', reply: 'ask_again' };
    }
    case 'confirming_slot':
      if (r.intent === 'change_slot' || r.intent === 'propose_slot' || r.intent === 'reschedule' || r.intent === 'ask_availability' || r.slotText)
        return { ...ev('slot_change_requested', {}, r.slotText ?? (r.intent === 'ask_availability' ? EARLIEST_WORDS : undefined)), ...(input.agreedSlot && r.slotText ? { agreed: true } : {}) };
      return { do: 'ask', kind: 'confirm_slot', targetId: id };
    case 'awaiting_staff':
      if (r.intent === 'change_slot' || r.intent === 'propose_slot' || r.intent === 'reschedule' || r.slotText)
        return ev('slot_change_requested', {}, r.slotText ?? undefined);
      return { do: 'reply', reply: 'still_checking' };
    default:
      return { do: 'reply', reply: 'offer_booking' };
  }
}

function forAppointment(input: TurnInput, id: string, state: AppointmentMachineState): TurnDecision {
  const r = input.reading;
  if (r.intent === 'cancel') return { do: 'ask', kind: 'confirm_cancel', targetId: id, purpose: 'cancel' };
  if (r.intent === 'cant_come') return { do: 'ask', kind: 'cancel_or_move', targetId: id };
  if (r.intent === 'reschedule' || r.intent === 'change_slot')
    return state === 'held' ? { do: 'appointment_event', id, event: 'change_requested' } : { do: 'ask', kind: 'confirm_cancel', targetId: id, purpose: 'reschedule' };
  if (r.intent === 'paid') {
    if (input.deposit?.state === 'proof_received') return { do: 'reply', reply: 'proof_in_review' };
    // B-62: "I paid" with no photo stops the hold clock like a photo would, and staff check; with nothing to pay, it is said.
    return input.deposit && OPEN_DEPOSIT.has(input.deposit.state) ? { do: 'proof', depositId: input.deposit.id, claimed: true } : { do: 'reply', reply: 'no_deposit_due' };
  }
  if (r.intent === 'withdraw') return { do: 'reply', reply: 'thanks' };
  if (BOOKING_INTENTS.has(r.intent)) return { do: 'start_request', data: withArtist(dataOf(r), r, input.artists), slotText: r.slotText };
  return { do: 'reply', reply: r.intent === 'greeting' ? 'greeting' : 'answer' };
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
  reading: Interpretation | null;
  /** The customer named a slot that could not be offered: not understood, or a day with nothing free (never silent). */
  slotNote?: { kind: 'unclear'; said?: string } | { kind: 'which_day' } | { kind: 'part_full'; day: string } | { kind: 'day_full'; day: string | null; why?: string; lastDay?: string; note?: string | null } | null;
  /** B-28: the bot moved on to the next person's request (null: the customer's own); its question is `question`. */
  movedOnTo?: string | null;
  /** BC-084: what the bot took from the conversation staff held, for staff to see. */
  caughtUp?: CaughtUp;
  /** B4: the slots offered are on a day the customer named earlier, as these words say it. */
  askedBefore?: string | null;
}
