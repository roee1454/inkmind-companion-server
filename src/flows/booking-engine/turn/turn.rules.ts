import type { BookingRequestMachineEvent, BookingRequestMachineState } from '../../../domain/booking-requests/machine/machine.rules.js';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import type { Interpretation } from '../interpret/interpretation.rules.js';
import { appointmentNamed, newSlotWords, samePerson } from './decision/appointment.rules.js';
import type { Focus, FocusCandidates, RequestData, TurnDecision, TurnInput } from './decision/decision.rules.js';
import { MOST_ASK_AGAIN } from './handoff.rules.js';
import { offeredDay } from './request.rules.js';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { artistByName } from './words.rules.js';

// docs/bot-spec README: the model only reads the message; these rules decide what the engine does with
// it. Every action targets one entity by id (rule 3); anything unclear is asked again, and a third
// unclear reading in a row goes to staff (X9).

/** What the conversation is about now: the open request, else a held appointment, else the next confirmed one. */
export function pickFocus(c: FocusCandidates): Focus {
  if (c.openRequest) return { entity: 'booking_request', ...c.openRequest };
  const held = c.appointments.find((a) => a.state === 'held');
  const next = held ?? c.appointments.find((a) => a.state === 'confirmed');
  return next ? { entity: 'appointment', id: next.id, state: next.state } : null;
}

/** Deposit states in which a file from the customer may be the proof. */
const OPEN_DEPOSIT = new Set(['awaiting_form', 'required', 'proof_received']);

/** The value of the "doesn't matter" option of the artist list, and the interpreter's word for it. */
export const ANY_ARTIST = 'any';

/** About something that is already there: another person named with these is not one more booking. */
const ABOUT_EXISTING = new Set(['cancel', 'reschedule', 'cant_come', 'paid', 'signed', 'status', 'withdraw', 'undo', 'leave_waitlist']);
const ABOUT_APPOINTMENT = new Set(['cancel', 'reschedule', 'cant_come']);
/** Questions about an appointment that exists: the person named in the answer is the one the question was about. */
const APPOINTMENT_QUESTIONS = new Set(['confirm_cancel', 'choose_target', 'cancel_or_move']);
/** After "is the new artist OK?", other ways to say no. */
const NOT_THIS_ARTIST = new Set(['other_artist', 'choose_artist', 'withdraw']);
const ANSWERS = new Set(['confirm', 'decline', 'choose_option']);

const BOOKING_INTENTS = new Set(['book', 'choose_kind', 'give_details', 'propose_slot', 'ask_availability', 'choose_artist']);

/** The words for the earliest free time: `ask_availability` with no time named offers the three earliest days (B-50). */
export const EARLIEST_WORDS = 'earliest';

/** Something in the reading the engine can act on, whatever the model thought of its own certainty (B-11). */
function actionable(r: Interpretation): boolean {
  return Boolean(r.slotText || r.option || r.artist || r.description || r.placement || r.size !== null || r.kind || r.bigPiece);
}

function dataOf(r: Interpretation): RequestData {
  const details: RequestData['details'] = {};
  if (r.description) details.description = r.description;
  if (r.placement) details.placement = r.placement;
  if (r.size !== null) details.size = r.size;
  if (r.style) details.style = r.style;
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
  // A photo with a caption that asks nothing ("הנה תמונת השראה") is a reference too, not something to ask again.
  if (input.media > 0 && (input.textless || r.confidence === 'low' || r.intent === 'other' || r.intent === 'greeting')) {
    // BC-175: a picture for the only tattoo booked is a new sketch for its artist.
    if (f?.entity === 'appointment' && input.appointments.length === 1) return { do: 'change_details', id: f.id, details: {}, bigPiece: false, said: input.text || null };
    // BC-189: while the details are collected a picture is an answer: the bot asks for what is missing, or goes on to the artist.
    if (f?.entity === 'booking_request' && f.state === 'collecting_details') return { do: 'request_event', id: f.id, event: 'details_given', data: withArtist(dataOf(r), r, input.artists), picture: true };
    return { do: 'reply', reply: f ? 'reference_saved' : 'picture_first' };
  }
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
  if (r.confidence === 'low' && !actionable(r) && !namesArtist && !(input.inspiredFollowUp && f?.entity === 'booking_request' && f.state === 'collecting_details') && !['faq', 'question', 'ask_price', 'greeting', 'thanks', 'hold_on', 'status'].includes(r.intent))
    return input.unclearStreak >= MOST_ASK_AGAIN ? { do: 'handoff', reason: 'unclear' } : { do: 'reply', reply: 'ask_again' };

  // Conversation moves that change nothing (B-79, B-80).
  if (r.intent === 'hold_on') return { do: 'reply', reply: 'hold_on' };
  if (r.intent === 'undo') return q?.kind === 'confirm_cancel' ? answerTo({ ...input, reading: { ...r, intent: 'decline', confidence: 'high' } }, q) : { do: 'reply', reply: 'undo' };
  if (r.intent === 'thanks' && !actionable(r)) return { do: 'reply', reply: 'thanks' };

  // B-25: "כן, תכניסו אותי לרשימה" is about the waiting list, not a yes to the slot question.
  if (r.intent === 'leave_waitlist' && input.waitlist) return { do: 'waitlist_event', id: input.waitlist.id, event: 'left' };
  if (r.intent === 'waitlist') {
    if (input.waitlist) return { do: 'reply', reply: 'waitlist_place', waitlistId: input.waitlist.id };
    const artistId = (r.artist && artistByName(input.artists, r.artist)) || input.textArtist;
    return input.wanted ? { do: 'join_waitlist', start: input.wanted, ...(artistId ? { artistId } : {}) } : { do: 'reply', reply: 'ask_again' };
  }
  if (r.intent === 'paid' && f?.entity !== 'appointment') return { do: 'reply', reply: input.deposit?.state === 'proof_received' ? 'proof_in_review' : 'payment_noted' };

  // B-23, B-69: "בטל את של שישי" names the appointment, even with another one or an open request.
  const who = r.participant?.trim() || null;
  const named = ABOUT_APPOINTMENT.has(r.intent) || (r.intent === 'change_slot' && who) ? appointmentNamed(input.appointments, who, r.slotText ?? r.question, r.intent !== 'cancel') : null;
  if (named && !(f?.entity === 'booking_request' && input.replaces === named && r.intent !== 'cancel')) return forAppointment(input, named);

  const theirs = who && !named ? aboutTheirs(input, who) : null;
  if (theirs) return theirs;

  if (q && (pickedOption(input) || (!input.staffSpokeLast && (saidYes(input) || saidNo(input))))) return answerTo(input, q);
  // BC-199: "I wanted Dor" and "then never mind" are a no to the artist the appointment was given to.
  if (q?.kind === 'artist_change' && !input.staffSpokeLast && NOT_THIS_ARTIST.has(r.intent)) return { do: 'handoff', reason: 'artist_change' };
  const gated = f?.entity === 'appointment' && f.state === 'held' && input.formPending ? f.id : null;
  if (r.intent === 'status') return statusReply(input);
  // Roee 2026-12-26: "it is expensive" is explained, then only "would you like to set an appointment?", with no days. The
  // day talked about before is kept for the yes. A day in the same message is answered as asked.
  if (r.intent === 'haggle') {
    const asks = f?.entity === 'booking_request' && f.state === 'choosing_slot' && !input.replaces && !r.slotText;
    const day = asks ? offeredDay(q) : null;
    return { do: 'reply', reply: 'haggle', ...(asks ? { thenBook: day ? { slotText: toYmd(day) } : {} } : {}) };
  }
  if (r.intent === 'ask_price' && !gated) return priceAsked(input);
  if (r.intent === 'faq' || r.intent === 'question' || r.intent === 'ask_price')
    // Roee 2026-12-20: the question is answered and the missing health form asked for in the same message.
    return gated ? { do: 'reply', reply: 'sign_form_first', appointmentId: gated } : { do: 'reply', reply: 'answer' };
  if (r.intent === 'signed' && gated) return { do: 'reply', reply: 'form_not_received', appointmentId: gated };

  if (f?.entity === 'booking_request' && r.intent === 'cancel' && input.studioCancelled) return { do: 'handoff', reason: 'wants_human' };
  if (f?.entity === 'booking_request') return forRequest(input, f.id, f.state);
  if ((r.intent === 'cancel' || r.intent === 'reschedule') && input.appointments.length > 1)
    return { do: 'ask', kind: 'choose_target', targetId: null, purpose: r.intent, ...(r.intent === 'reschedule' && r.slotText ? { slotText: r.slotText } : {}) };
  if (f?.entity === 'appointment') return forAppointment(input, f.id);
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
  if (!who || ABOUT_EXISTING.has(r.intent) || (input.openRequests ?? []).some((o) => o.participant && samePerson(o.participant, who))) return null;
  if (input.question && APPOINTMENT_QUESTIONS.has(input.question.kind) && ANSWERS.has(r.intent)) return null;
  if ((r.intent === 'change_slot' || r.intent === 'give_details') && appointmentNamed(input.appointments, who, null)) return null;
  const data = withArtist(dataOf(r), r, input.artists);
  if (input.focus?.entity === 'booking_request') return { do: 'add_participant', participant: who, data };
  return r.withSelf ? { do: 'start_request', data, slotText: r.slotText, alsoFor: who } : { do: 'start_request', data, slotText: r.slotText, participant: who };
}

/**
 * Cancelling or moving something of a person with no appointment by that name: their own open request closes;
 * otherwise the bot asks which appointment is meant, never touching someone else's.
 */
function aboutTheirs(input: TurnInput, who: string): TurnDecision | null {
  const { intent, slotText } = input.reading;
  if (!ABOUT_APPOINTMENT.has(intent) && intent !== 'withdraw') return null;
  const request = input.openRequests?.find((o) => o.participant && samePerson(o.participant, who));
  if (request) return request.id !== input.focus?.id && (intent === 'cancel' || intent === 'withdraw') ? { do: 'request_event', id: request.id, event: 'cancelled', data: {} } : null;
  if (intent === 'withdraw' || !input.appointments.length) return null;
  const purpose = intent === 'reschedule' ? 'reschedule' : 'cancel';
  return { do: 'ask', kind: 'choose_target', targetId: null, purpose, ...(purpose === 'reschedule' && slotText ? { slotText } : {}) };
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

/**
 * BC-180: a price comes only from the artist's estimate, which needs the idea, the place and the size. So the question
 * opens a tattoo request, or moves the open one, and the customer is asked for what is missing. Past the details it is
 * answered from the facts, the estimate among them.
 */
function priceAsked(input: TurnInput): TurnDecision {
  const r = input.reading;
  const f = input.focus;
  const data = withArtist({ ...dataOf(r), kind: 'session' }, r, input.artists);
  const answer: TurnDecision = { do: 'reply', reply: 'answer' };
  if (r.kind === 'consultation') return answer;
  if (!f) return input.openProject ? answer : { do: 'start_request', data, slotText: r.slotText };
  if (f.entity === 'appointment') return answer;
  if (f.state === 'choosing_kind') return { do: 'request_event', id: f.id, event: 'kind_chosen', data };
  if (f.state === 'collecting_details' && !data.details && !data.bigPiece) return { do: 'reply', reply: 'price_first' };
  if (f.state === 'collecting_details' || f.state === 'awaiting_estimate') return forRequest(input, f.id, f.state);
  return answer;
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
    case 'want_slot':
      if (saidYes(input)) return { do: 'check_slot', id, text: input.reading.slotText ?? q.slotText ?? EARLIEST_WORDS, start: null };
      return { do: 'reply', reply: saidNo(input) ? 'not_now' : 'ask_again' };
    case 'choose_target': {
      const [, picked] = (value ?? '').split(':');
      const targetId = picked ?? appointmentNamed(input.appointments, input.reading.participant, input.reading.slotText);
      if (!targetId) return { do: 'reply', reply: 'ask_again' };
      if (q.change) return { do: 'change_details', id: targetId, ...q.change };
      if (q.purpose === 'reschedule' && q.slotText) return moveAppointment(input, targetId, q.slotText);
      return { do: 'ask', kind: 'confirm_cancel', targetId, purpose: q.purpose ?? 'cancel' };
    }
    case 'confirm_slot':
      if (saidYes(input)) return { do: 'request_event', id, event: 'slot_confirmed', data: {} };
      if (saidNo(input)) return { do: 'request_event', id, event: 'slot_change_requested', data: {} };
      return { do: 'reply', reply: 'ask_again' };
    case 'confirm_cancel':
      if (saidYes(input)) {
        if (q.purpose !== 'reschedule') return { do: 'appointment_event', id, event: 'cancel_confirmed' };
        return moveAppointment(input, id, q.slotText, true);
      }
      // B3: no to cancelling the appointment being moved keeps it, and the move is dropped (A16).
      if (saidNo(input) && input.replaces === id && input.focus?.entity === 'booking_request')
        return { do: 'request_event', id: input.focus.id, event: 'cancelled', data: {} };
      if (saidNo(input)) return { do: 'reply', reply: 'cancel_kept' };
      return { do: 'reply', reply: 'ask_again' };
    case 'cancel_or_move': {
      const purpose = value === 'cancel' || value === 'reschedule' ? value : null;
      if (purpose === 'reschedule') return moveAppointment(input, id, q.slotText);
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
    case 'artist_change':
      if (saidYes(input)) return { do: 'artist_change_ok', id };
      return saidNo(input) ? { do: 'handoff', reason: 'artist_change' } : { do: 'reply', reply: 'ask_again' };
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
  // BC-175: details said while an appointment is being moved are about that appointment.
  if (r.intent === 'give_details' && input.replaces && data.details) return changeBooked(input, input.replaces);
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
  if ((r.intent === 'other_artist' || (r.intent === 'choose_artist' && named && state !== 'collecting_details')) && state !== 'choosing_kind' && state !== 'choosing_artist')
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
      if (saidNo(input) || r.intent === 'decline') return ev('details_given', { ...withArtist(data, r, input.artists), insistEstimate: true });
      // "Don't know the size" is an answer too: once after the follow-up it turns to a consultation (R14). An artist named with the details is kept (BC-083).
      return data.details || data.bigPiece || r.intent === 'give_details' || input.inspiredFollowUp ? ev('details_given', withArtist(data, r, input.artists)) : { do: 'reply', reply: 'ask_again' };
    case 'awaiting_estimate':
      return data.details || data.bigPiece ? ev('details_added', data) : { do: 'reply', reply: 'waiting_for_artist' };
    case 'choosing_slot': {
      // "I would like to book" is also a yes to "would you like to set an appointment?".
      const kept = r.intent === 'book' && input.question?.kind === 'want_slot' ? input.question.slotText : null;
      const text = r.slotText ?? kept ?? (r.intent === 'ask_availability' || r.intent === 'book' ? EARLIEST_WORDS : null);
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

/**
 * A move goes on at once when the new time is known, and that time's own confirmation is the only yes asked. With
 * none a confirmed appointment is asked about first; a held one is still free to move and goes back to a request.
 */
function moveAppointment(input: TurnInput, id: string, kept?: string, sure = false): TurnDecision {
  const a = input.appointments.find((x) => x.id === id);
  // One person has one open request: a second move, or a move beside a new booking, is for staff.
  if (input.focus?.entity === 'booking_request' && (input.openRequests ?? []).some((o) => (o.participant ?? null) === (a?.participant ?? null))) return { do: 'handoff', reason: 'unclear' };
  const slotText = newSlotWords(input.reading.slotText, a?.start) ?? newSlotWords(kept, a?.start);
  const held = (a ?? input.focus)?.state === 'held';
  if (!held && !slotText && !sure) return { do: 'ask', kind: 'confirm_cancel', targetId: id, purpose: 'reschedule' };
  return { do: 'appointment_event', id, event: held ? 'change_requested' : 'reschedule_requested', ...(slotText ? { slotText } : {}) };
}

/** BC-175: another size, place or sketch for a booked tattoo. With several booked and none named, the bot asks which. */
function changeBooked(input: TurnInput, id: string): TurnDecision {
  const r = input.reading;
  const change = { details: dataOf(r).details ?? {}, bigPiece: r.bigPiece, said: input.text || null };
  const target = input.appointments.length > 1 && !input.replaces ? appointmentNamed(input.appointments, r.participant?.trim() || null, r.slotText) : id;
  return target ? { do: 'change_details', id: target, ...change } : { do: 'ask', kind: 'choose_target', targetId: null, change };
}

function forAppointment(input: TurnInput, id: string): TurnDecision {
  const r = input.reading;
  if (r.intent === 'cancel') return { do: 'ask', kind: 'confirm_cancel', targetId: id, purpose: 'cancel' };
  if (r.intent === 'cant_come') {
    const slotText = newSlotWords(r.slotText, input.appointments.find((a) => a.id === id)?.start);
    return { do: 'ask', kind: 'cancel_or_move', targetId: id, ...(slotText ? { slotText } : {}) };
  }
  if (r.intent === 'reschedule' || r.intent === 'change_slot') return moveAppointment(input, id);
  if (r.intent === 'paid') {
    if (input.deposit?.state === 'proof_received') return { do: 'reply', reply: 'proof_in_review' };
    // B-62: "I paid" with no photo stops the hold clock like a photo would, and staff check; with nothing to pay, it is said.
    return input.deposit && OPEN_DEPOSIT.has(input.deposit.state) ? { do: 'proof', depositId: input.deposit.id, claimed: true } : { do: 'reply', reply: 'no_deposit_due' };
  }
  if (r.intent === 'withdraw') return { do: 'reply', reply: 'thanks' };
  if (r.intent === 'give_details') return changeBooked(input, id);
  if (BOOKING_INTENTS.has(r.intent)) return { do: 'start_request', data: withArtist(dataOf(r), r, input.artists), slotText: r.slotText };
  return { do: 'reply', reply: r.intent === 'greeting' ? 'greeting' : 'answer' };
}
