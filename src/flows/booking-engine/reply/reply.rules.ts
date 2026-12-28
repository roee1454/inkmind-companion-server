import type { BookingEstimate } from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import type { BotTexts } from '../../../domain/settings/settings.rules.js';
import type { EngineStep } from '../booking-engine.rules.js';
import type { SlotCheck } from '../slots/slot.service.js';
import { changedParts } from '../turn/booked/change.rules.js';
import type { TurnDecision } from '../turn/decision/decision.rules.js';
import { OPEN_QUESTION, slotLabel } from '../turn/question.rules.js';
import { dayAndHour } from './facts/booked.rules.js';
import type { SayWhat } from './wording/goals.rules.js';
import { type Include, includeOf } from './wording/include.rules.js';
import { appointmentVars, noShowText, fillText, KIND_LABEL, renderOptions, reviewText, slotVars, yourWords, unknownArtistText } from './text.rules.js';

// What the bot says after a turn (docs/bot-spec README): the machine decides what to say, the model only
// phrases the `say` parts, and sensitive texts (the slot confirmation, booking confirmed, payment) go out
// as the studio wrote them.

/**
 * A fixed text goes after the phrased part, unless `first` (a text the phrased question follows, such as the estimate).
 * An `own` text is a message of its own, after the others.
 * An `include` is a list the phrased part says in its own sentence; `text` is the list as code writes it, for when it did not.
 */
export type ReplyPart =
  | { kind: 'fixed'; text: string; first?: boolean; own?: boolean }
  | { kind: 'say'; what: SayWhat; facts: string[] }
  | { kind: 'include'; text: string; include: Include };

export interface ReplyInput {
  decision: TurnDecision;
  steps: readonly EngineStep[];
  slot: SlotCheck | null;
  question: BotQuestion | null;
  faqAnswer: string | null;
  /** For a review request (A23): the studio's name and its review links. */
  review?: { studioName: string; googleReviewLink: string | null; easyReviewLink: string | null } | null;
  /** The customer's question, in a few words, when there is no FAQ answer. */
  customerQuestion: string | null;
  /** The studio's days and hours (its artists' hours merged), a fact for questions no FAQ entry answers. */
  studioHours?: string | null;
  /** A further question of the same message that no FAQ entry answers. */
  otherQuestion?: string | null;
  /** B-77: the customer has no open request and no appointment, so an answer ends with an offer to book. */
  inviteBooking?: boolean;
  /** Facts a free answer may use: the customer's next appointment, the price policy, an estimate given. */
  answerFacts?: string[];
  /** BC-180: the customer asked what the tattoo would cost. */
  priceAsked?: boolean;
  /** BC-087: after an answer to a question asked mid-booking, where the booking stands (its open question, what is missing). */
  resumeFlow?: string[] | null;
  /**
   * B-35: a question asked beside the main thing ("כן מאשר. אפשר לבוא עם חבר?"), answered after it. The FAQ answer
   * of such a message goes with it.
   */
  sideQuestion?: string | null;
  /** The artist name the customer wrote that the studio does not have (B-54). */
  askedArtist?: string | null;
  /** The customer named a slot that could not be offered this turn. */
  slotNote?: { kind: 'unclear'; said?: string } | { kind: 'which_day' } | { kind: 'part_full'; day: string } | { kind: 'day_full'; day: string | null; why?: string; lastDay?: string; note?: string | null } | null;
  /** B4: the slot offered is on a day the customer named before; their words, as a fact. */
  askedBefore?: string | null;
  /** Given back to the bot with nothing unanswered (B-30): the open question is asked again, or what the booking waits for (`resumeFlow`). */
  pickUp?: boolean;
  /** The FAQ answer covers the customer's (first) question; unset means it does whenever there is one. */
  questionAnswered?: boolean;
  texts: BotTexts;
  /** The request after the turn, for the slot confirmation and the facts of the `say` parts. */
  request: {
    state?: string;
    /** B-28: who the request is for when it is not the customer. */
    participant?: string | null;
    kind: 'consultation' | 'session' | 'touch_up' | null;
    artistName: string | null;
    proposedStart: Date | null;
    /** The deposit still to pay for it, in shekels, or null for none. */
    deposit: number | null;
    /** The request moves an appointment: its time, whether it stands until the new one is settled, and whether its deposit was already sent. */
    moves?: { start: Date; stands: boolean; depositSent: boolean } | null;
    missing: string[];
    /** Inspiration pictures the customer sent for this request. */
    inspirationPictures?: number;
    /** "ראשון–חמישי 10:00–19:00", the artist's days and hours. */
    artistHours: string | null;
    /** The day an away artist is back (R8), as d.m. */
    artistBackOn?: string | null;
    /** The artist's estimate, for `send_estimate`. */
    estimate: BookingEstimate | null;
    staffRejectionReason: string | null;
    /** BC-097: the booking as it stands, one fact a line. */
    known?: string[];
  } | null;
  /** The customer's waitlist entry the turn is about: their place in line, the slot waited for or offered, and the appointment they have meanwhile, which stays (`keeps`). */
  waitlist?: { place: number | null; start: Date | null; artistName: string | null; asked?: Date | null; keeps?: Date | null } | null;
  /** The abandoned request whose choices are offered again (R50). */
  resume?: { kind: string | null; artistName: string | null; description: string | null } | null;
  /** The open project whose next session is offered (R4). */
  project?: { title: string | null; artistName: string | null; firstSession?: boolean } | null;
  /** B-28: the bot moved on to the next person's request this turn (null: the customer's own). */
  movedOnTo?: string | null;
  /** The appointment the question or the change of this turn is about, in one line. */
  about?: string | null;
  /** The customer's appointments ahead, a line each: they stand when only an open request is closed. */
  standing?: string[];
  /** The appointment a request became this turn, for the studio texts that follow the hold. */
  appointment: {
    /** B-28: who the appointment is for when it is not the customer; their health form is theirs to fill. */
    participant?: string | null;
    kind: 'consultation' | 'session' | 'touch_up';
    artistName: string | null;
    start: Date;
    /** The health form link when a form is needed. */
    formLink: string | null;
    /** The deposit to pay now (no form pending), in shekels. */
    deposit: number | null;
    paymentInstructions: string | null;
    /** For a hold reminder: whole hours until the hold ends. */
    hoursLeft: number | null;
    /** A new appointment that needs no form: until when the signed one is valid (H1). */
    formValidUntil?: Date | null;
    /** A new time with nothing left for the customer to do: what the studio still checks. */
    checking?: 'payment' | 'form' | null;
  } | null;
}

/** Why a named day has nothing (B-38): the day with its date, the reason, and whether nearer days follow. */
function dayFullFacts(note: Extract<NonNullable<ReplyInput['slotNote']>, { kind: 'day_full' }>, alternatives: boolean): string[] {
  const why: Record<string, string> = {
    past: 'היום הזה כבר עבר',
    same_day: 'אי אפשר לקבוע לאותו יום, רק ממחר והלאה',
    beyond_horizon: `אפשר לקבוע רק עד ${note.lastDay ?? ''}`,
    closed: `הסטודיו סגור ביום הזה${note.note ? ` (${note.note})` : ''}`,
    off_day: 'אין מקעקע שעובד ביום הזה',
    full: 'אין מקום פנוי ביום הזה',
  };
  return [
    ...(note.day ? [`היום: ${note.day}`] : []),
    ...(note.why ? [why[note.why] ?? why.full!] : []),
    ...(alternatives ? ['המועדים הקרובים הפנויים הם אלה שחייבים להופיע'] : []),
  ];
}

const PROBLEM_FACT: Record<string, string> = {
  past: 'המועד כבר עבר',
  same_day: 'אי אפשר לקבוע לאותו יום, רק ממחר והלאה',
  beyond_horizon: 'המועד רחוק מדי, אפשר לקבוע עד כמה חודשים קדימה',
  closed: 'הסטודיו סגור במועד הזה',
  outside_hours: 'זה מחוץ לשעות העבודה של המקעקע',
  artist_unknown: 'לא מצאתי את המקעקע',
  taken: 'המועד תפוס',
};

/** Who sees the picture: an artist only once one is settled (BC-189). */
function pictureFacts(r: ReplyInput['request']): string[] {
  if (!r) return [];
  if (r.artistName) return [`${r.artistName} יראה אותה`];
  return r.state === 'awaiting_estimate' ? ['המקעקע יראה אותה'] : ['עוד לא נבחר מקעקע'];
}

export function planReply(input: ReplyInput): ReplyPart[] {
  const parts: ReplyPart[] = [];
  // B-28: a request for someone else says so in every phrased part, so the bot never talks as if it were the customer's.
  const forWhom = input.request?.participant && input.movedOnTo === undefined ? [`הבקשה בשביל: ${yourWords(input.request.participant)}`] : [];
  const say = (what: SayWhat, facts: string[] = []) => parts.push({ kind: 'say', what, facts: [...facts, ...forWhom] });
  // R12: one artist is introduced with his work; several are listed.
  const sayArtists = () => {
    const only = input.question?.kind === 'choose_artist' && input.question.options.length === 1 ? input.question.options[0]! : null;
    if (only) say('introduce_artist', [`המקעקע: ${only.label.split(/:\s+(?=https?:)/u)[0]}`]);
    else say('list_artists', input.priceAsked ? ['הלקוח שאל כמה יעלה: זה תלוי בגודל ובעיצוב, והמקעקע ייתן לו הערכה'] : []);
  };
  const fixed = (text: string, first = false) => parts.push({ kind: 'fixed', text, ...(first ? { first } : {}) });
  const r = input.request;
  const missing = r?.missing.length ? [`חסר: ${r.missing.join(', ')}`] : [];
  const about = input.about ? [`התור: ${input.about}`] : [];
  // While a confirmed appointment is being moved it stands, so the customer never thinks they lost it.
  const stands = r?.moves?.stands ? [`התור הקיים ב${dayAndHour(r.moves.start)} נשאר עד שהמועד החדש נסגר`] : [];
  const effects = new Set(input.steps.flatMap((s) => s.effects));
  const d = input.decision;

  if (input.pickUp && input.question) {
    const slot = input.question.kind === 'confirm_slot' && r?.proposedStart ? [`המועד: ${slotLabel(r.proposedStart)}`] : [];
    say('pick_up', [`השאלה הפתוחה: ${OPEN_QUESTION[input.question.kind]}`, ...slot]);
  } else if (input.pickUp && input.resumeFlow) say('resume_flow', input.resumeFlow);
  // D9: a customer writing in another language gets one fixed line they can read, and staff.
  if (d.do === 'handoff' && d.reason === 'language') {
    fixed(LANGUAGE_HANDOFF);
    return parts;
  }
  if (d.do === 'handoff' && d.reason === 'other_person') {
    say('other_person');
    return parts;
  }
  if (d.do === 'handoff' || effects.has('tell_customer_staff_will_answer')) {
    // BC-088: a handoff tells the customer in the studio's fixed words; a complaint is answered with a person's words first.
    if (d.do === 'handoff' && d.reason === 'complaint') say('handed_to_staff', ['הלקוח לא מרוצה ממשהו שקרה']);
    else fixed(input.texts.staffHoldAck);
    return parts;
  }
  if (d.do === 'reply') {
    if (d.reply === 'answer') {
      const studio = [...(input.studioHours ? [`שעות הסטודיו: ${input.studioHours}`] : []), ...(input.answerFacts ?? [])];
      if (input.faqAnswer) fixed(input.faqAnswer, true);
      if (!(input.questionAnswered ?? Boolean(input.faqAnswer)))
        say('answer_question', [...(input.customerQuestion ? [`השאלה: ${input.customerQuestion}`] : []), ...studio]);
      if (input.otherQuestion) say('answer_question', [`השאלה: ${input.otherQuestion}`, ...studio]);
      if (input.resumeFlow) say('resume_flow', input.resumeFlow);
      if (input.inviteBooking && !input.question) say('invite_booking');
    } else if (d.reply === 'sign_form_first') {
      // Roee 2026-12-20: the question is answered (or passed to staff), and the missing health form asked for with it.
      const studio = [...(input.studioHours ? [`שעות הסטודיו: ${input.studioHours}`] : []), ...(input.answerFacts ?? [])];
      if (input.faqAnswer) fixed(input.faqAnswer, true);
      if (input.customerQuestion && !(input.questionAnswered ?? Boolean(input.faqAnswer))) say('answer_question', [`השאלה: ${input.customerQuestion}`, ...studio]);
      say('sign_form_first');
    } else if (d.reply === 'haggle') {
      say('haggle', [...(input.customerQuestion ? [`מה הלקוח כתב: ${input.customerQuestion}`] : []), ...(input.answerFacts ?? [])]);
      if (d.thenBook || (input.inviteBooking && !input.question)) say('ask_to_book');
    } else if (d.reply === 'reference_saved') {
      say('reference_saved', pictureFacts(r));
      // While the artist prepares the estimate that is all there is to say; otherwise the booking goes on (BC-189).
      if (input.resumeFlow && r?.state !== 'awaiting_estimate') say('resume_flow', input.resumeFlow);
    } else if (d.reply === 'price_first') say('price_needs_details', missing);
    else if (d.reply === 'unknown_artist' && input.question?.kind === 'choose_artist') fixed(unknownArtistText(input.askedArtist ?? null, input.question));
    else if (d.reply === 'unknown_artist') say('unknown_artist', input.askedArtist ? [`השם שהלקוח כתב: ${input.askedArtist}`] : []);
    else say(REPLY_SAY[d.reply], d.reply === 'waitlist_place' && input.waitlist?.place ? [`מקום ברשימה: ${input.waitlist.place}`] : []);
  }
  if (d.do === 'ask') {
    if (d.kind === 'choose_kind') say('ask_kind');
    else if (d.kind === 'choose_artist') sayArtists();
    else if (d.kind === 'choose_target') say('choose_target');
    else if (d.kind === 'cancel_or_move') say('cancel_or_move', about);
    else if (d.kind === 'next_session')
      say('offer_next_session', [
        ...(input.project?.firstSession ? ['פגישת הייעוץ כבר הייתה, ועכשיו מדובר בקעקוע עצמו: הסשן הראשון'] : []),
        ...(input.project?.title ? [`הפרויקט: ${input.project.title}`] : []),
        ...(input.project?.artistName ? [`המקעקע: ${input.project.artistName}`] : []),
      ]);
    else if (d.kind === 'resume_request')
      say('offer_resume', [
        ...(input.resume?.kind ? [`סוג: ${input.resume.kind}`] : []),
        ...(input.resume?.description ? [`הקעקוע: ${input.resume.description}`] : []),
        ...(input.resume?.artistName ? [`המקעקע: ${input.resume.artistName}`] : []),
      ]);
    else if (d.kind === 'confirm_cancel') say(d.purpose === 'reschedule' ? 'confirm_reschedule' : 'confirm_cancel', about);
    else if (d.kind === 'confirm_slot' && r?.proposedStart) fixed(slotConfirmation(input.texts, r));
  }

  if (d.do === 'request_event' && d.picture) say('reference_saved', pictureFacts(r));

  // What the machines did, in the order a customer should hear it.
  // A20: the studio's apology comes first; the free slots it offers follow as a list.
  if (input.appointment && effects.has('send_studio_apology')) fixed(fillText(input.texts.studioCancelled, appointmentVars(input.appointment)), true);
  if (input.appointment && effects.has('send_no_show')) fixed(noShowText(input.appointment.start), true);
  if (effects.has('send_review_request') && input.review) fixed(reviewText(input.review));
  if (effects.has('offer_next_session'))
    say('offer_next_session_healed', [
      ...(input.project?.title ? [`הפרויקט: ${input.project.title}`] : []),
      ...(input.project?.artistName ? [`המקעקע: ${input.project.artistName}`] : []),
    ]);
  // B-72: the estimate is a fixed text (docs/bot-spec/01 §4), never re-worded: the range, the session length, the sessions.
  if (effects.has('send_estimate') && r?.estimate) fixed(estimateText(r.estimate, r.artistName), true);
  if (effects.has('tell_consultation_needed')) say('consultation_needed');
  if (effects.has('tell_artist_declined')) say('artist_declined');
  // B-05: a proof staff turned down is said, and the third time staff take it from there.
  const proofRejected = input.steps.find((s) => s.entity === 'deposits' && s.effects.includes('send_rejection_reason'));
  if (proofRejected) fixed(proofRejected.effects.includes('hand_to_staff') ? PROOF_REJECTED_LAST : PROOF_REJECTED);
  else if (effects.has('send_rejection_reason') && r?.staffRejectionReason) fixed(r.staffRejectionReason);
  // B-06: a health form staff turned down cancels the appointment; the customer hears it, and staff explain.
  if (effects.has('reject_appointment')) fixed(FORM_REJECTED);
  // B-95: "needs a consultation" is said once, not also as a suggestion.
  if (effects.has('switch_to_consultation') && !effects.has('tell_consultation_needed')) say('suggest_consultation');
  if (effects.has('suggest_consultation')) say('suggest_consultation');
  if (effects.has('tell_sent_to_artist')) say('sent_to_artist', [...(r?.artistName ? [`המקעקע: ${r.artistName}`] : []), ...(r?.inspirationPictures ? ['התמונות שהלקוח שלח עוברות למקעקע, והוא יעריך לפיהן'] : [])]);
  if (effects.has('ask_missing_details')) say(input.priceAsked ? 'price_needs_details' : 'ask_missing_details', [...missing, ...(r?.inspirationPictures ? ['הלקוח שלח תמונות השראה, אז כנראה יש לו רעיון ברור'] : [])]);
  // An artist named with the kind is taken in the same turn (BC-049): the list that came first is not said.
  const artistTaken = input.steps.some((s) => s.entity === 'booking_requests' && s.event === 'artist_chosen');
  if (effects.has('list_artists') && !artistTaken && !(d.do === 'ask' && d.kind === 'choose_artist')) sayArtists();
  if (effects.has('ask_artist_return_ok'))
    say('ask_artist_return', [...(r?.artistName ? [`המקעקע: ${r.artistName}`] : []), ...(r?.artistBackOn ? [`פנוי מ־${r.artistBackOn}`] : [])]);
  const note = input.slotNote;
  const askedBefore = [...(input.askedBefore ? [input.askedBefore] : []), ...stands];
  if (input.slot && input.slot.check !== 'ok') {
    const facts = input.slot.problem === 'beyond_horizon' && input.slot.lastDay ? [`אפשר לקבוע רק עד ${input.slot.lastDay}`] : input.slot.problem ? [PROBLEM_FACT[input.slot.problem]!] : [];
    // B-41: the waitlist is offered once the customer turns the alternatives down, not with them.
    const taken = input.slot.check === 'taken' || effects.has('apologize_slot_taken');
    say(taken ? 'slot_taken' : 'slot_invalid', [...facts, ...askedBefore]);
  } else if (note?.kind === 'day_full') say('day_full', [...dayFullFacts(note, input.question?.kind === 'choose_slot'), ...askedBefore]);
  else if (note?.kind === 'part_full') say('part_full', [`היום: ${note.day}`, ...askedBefore]);
  else if (input.question?.kind === 'choose_slot' && !input.slot && d.do !== 'reply') say('offer_day_slots', [...askedBefore, ...(effects.has('send_studio_apology') ? ['הסטודיו ביטל את התור וכבר התנצל על זה, עכשיו רק מציעים מועד אחר'] : []), ...(effects.has('send_no_show') ? ['הלקוח לא הגיע לתור וכבר כתבנו לו על זה ושאלנו אם לקבוע מועד חדש, עכשיו רק מציעים מועדים'] : [])]);
  else if (note?.kind === 'unclear') say('slot_unclear', note.said ? [`התאריך ${note.said} לא קיים`] : []);
  else if (note?.kind === 'which_day') say('ask_which_day');
  // B-95: a rejection reason already asks for another time.
  if (effects.has('ask_slot') && !input.question && !effects.has('send_rejection_reason'))
    say('ask_slot', r?.artistHours ? [`הימים והשעות של ${r.artistName ?? 'המקעקע'}: ${r.artistHours}`] : []);
  if (effects.has('send_slot_confirmation') && r?.proposedStart) {
    // A changed time is confirmed in a few words, not with the full confirmation again (Roee, 2026-12-14).
    if (d.do === 'request_event' && d.event === 'slot_change_requested') {
      const v = slotVars(r.proposedStart);
      say('confirm_new_slot', [`המועד: יום ${v.weekday} ${v.date} ב־${v.time}`]);
    } else fixed(slotConfirmation(input.texts, r));
  }
  if (effects.has('tell_checking_with_staff')) say('checking_with_staff');
  if (d.do === 'request_event' && d.event === 'cancelled') say('request_cancelled', (input.standing ?? []).map((line) => `נשאר כמו שהוא, לא בוטל: ${line}`));
  if (d.do === 'artist_change_ok') fixed(ARTIST_CHANGE_OK, true);
  if (d.do === 'change_details') say('change_passed_on', [...about, ...(changedParts(d.details, d.bigPiece) ? [`השינוי: ${changedParts(d.details, d.bigPiece)}`] : d.said ? [] : ['הלקוח שלח תמונה חדשה'])]);
  if (effects.has('send_cancelled')) say('appointment_cancelled', about);
  if (d.do === 'appointment_event' && effects.has('hand_to_staff')) say('cancel_needs_staff', about);
  // A new time said with the move is answered itself (free, taken or a list), so "which day suits you?" is not asked.
  const answered = input.slot || note || input.question?.kind === 'choose_slot' || input.question?.kind === 'confirm_slot';
  if ((effects.has('open_reschedule_request') || effects.has('carry_requirements_to_request')) && !answered) say('reschedule_opened', stands);
  if (d.do === 'start_request' && input.question?.kind === 'choose_kind') say('ask_kind');
  if (effects.has('send_nudge')) say('nudge');
  // B-28: someone else to book for waits until the open request goes to staff; then the bot moves on to them.
  if (d.do === 'add_participant')
    say('participant_queued', [`גם בשביל: ${yourWords(d.participant)}`, ...(input.question ? [`השאלה הפתוחה עכשיו: ${OPEN_QUESTION[input.question.kind]}`] : [])]);
  if (input.movedOnTo !== undefined && input.question) {
    say('participant_next', [`עוברים עכשיו לבקשה של: ${input.movedOnTo ? yourWords(input.movedOnTo) : 'הלקוח עצמו'}`]);
    if (input.question.kind === 'choose_kind') say('ask_kind');
    else if (input.question.kind === 'choose_artist') sayArtists();
  }
  const w = input.waitlist;
  const wFacts = [...(w?.start ? [`המועד: ${slotLabel(w.start)}`] : []), ...(w?.artistName ? [`המקעקע: ${w.artistName}`] : [])];
  if (d.do === 'join_waitlist') say('waitlist_joined', [...wFacts, ...(w?.place ? [`מקום ברשימה: ${w.place}`] : []), ...(w?.keeps ? [`התור הקיים ב${dayAndHour(w.keeps)} נשאר בינתיים`] : [])]);
  if (d.do === 'join_waitlist' && input.question?.kind === 'confirm_slot' && r?.proposedStart) {
    const v = slotVars(r.proposedStart);
    say('confirm_new_slot', [`המועד: יום ${v.weekday} ${v.date} ב־${v.time}`]);
  }
  if (effects.has('send_offer')) say('waitlist_offer', [...wFacts, ...(w?.asked ? [`המועד שביקש: ${slotLabel(w.asked)} (המועד שהתפנה קרוב אליו, לא בדיוק הוא)`] : [])]);
  if (d.do === 'waitlist_event' && d.event === 'left') say('waitlist_left');
  if (d.do === 'waitlist_event' && d.event === 'declined') say('waitlist_declined', w?.keeps ? [`התור הקיים ב${dayAndHour(w.keeps)} נשאר כמו שהוא`] : []);
  if (d.do === 'waitlist_event' && d.event === 'accepted' && effects.has('create_held_appointment')) say('waitlist_moved', wFacts);
  if (effects.has('send_removed')) say('waitlist_removed');
  if (effects.has('send_expired')) say('waitlist_expired');
  if (effects.has('ack_proof')) say(d.do === 'proof' && d.claimed ? 'claim_received' : 'proof_received');
  if (effects.has('tell_customer_in_review')) say('proof_in_review');
  if (effects.has('remind_to_sign')) say('remind_to_sign');
  if (effects.has('tell_customer_staff_will_call')) say('form_in_review');
  const a = input.appointment;
  if (a && (effects.has('send_studio_apology') || effects.has('send_no_show'))) {
    // Said first, above; nothing is still missing from an appointment that is over.
  } else if (a && effects.has('send_hold_expired')) fixed(fillText(input.texts.holdExpired, appointmentVars(a)));
  else if (a && effects.has('send_booking_confirmed')) {
    fixed(fillText(input.texts.bookingConfirmed, appointmentVars(a)));
    const info = [input.texts.arrivalInfo, ...(a.kind === 'consultation' ? [] : [input.texts.tattooPreparation])].map((t) => t.trim()).filter(Boolean);
    if (info.length) parts.push({ kind: 'fixed', text: info.join('\n\n'), own: true });
  }
  else if (a && effects.has('send_reminder')) fixed(fillText(input.texts.appointmentReminder, appointmentVars(a)));
  else if (a) {
    // A hold reminder says what is still missing (A3): the form first, then the deposit.
    if (effects.has('send_hold_reminder')) fixed(fillText(input.texts.holdReminder, { ...appointmentVars(a), hoursLeft: String(a.hoursLeft ?? '') }));
    if (a.formValidUntil && !a.formLink) say('form_still_valid', [`בתוקף עד ${a.formValidUntil.getDate()}.${a.formValidUntil.getMonth() + 1}.${a.formValidUntil.getFullYear()}`]);
    // B-92: a reminder gives the link in a short line; "I held the slot for you" is said once, when it is held.
    if (a.formLink && (effects.has('send_hold_reminder') || (d.do === 'reply' && (d.reply === 'form_by_other' || d.reply === 'sign_form_first')))) fixed(`הקישור להצהרת הבריאות: ${a.formLink}`);
    else if (a.formLink) {
      // B-28: each person fills their own form; the link of someone else's appointment says whose it is.
      if (a.participant) fixed(`הקישור הבא הוא להצהרת הבריאות של ${yourWords(a.participant)}. ממלאים אותה בפרטים של ${yourWords(a.participant)}.`);
      fixed(fillText(input.texts.healthFormRequest, { ...appointmentVars(a), link: a.formLink }));
    }
    else if (a.checking) fixed(`המועד החדש שמור לך: ${dayAndHour(a.start)}. ${a.checking === 'payment' ? 'התשלום ששלחת' : 'הצהרת הבריאות שמילאת'} עדיין בבדיקה, ואעדכן כאן כשהתור סופי.`);
    else if (a.deposit !== null) fixed(fillText(input.texts.paymentDetails, { ...appointmentVars(a), paymentInstructions: a.paymentInstructions ?? '' }));
  }

  if (!(d.do === 'reply' && d.reply === 'answer') && d.do !== 'external') {
    const studio = [...(input.studioHours ? [`שעות הסטודיו: ${input.studioHours}`] : []), ...(input.answerFacts ?? [])];
    if (input.faqAnswer) fixed(input.faqAnswer);
    if (input.sideQuestion && !(input.questionAnswered ?? Boolean(input.faqAnswer))) say('answer_question', [`השאלה: ${input.sideQuestion}`, ...studio]);
    if (input.otherQuestion && input.sideQuestion) say('answer_question', [`השאלה: ${input.otherQuestion}`, ...studio]);
  }
  // Someone who said thanks or asked for a moment still sees the list above; it is not said again (BC-170). "No such
  // artist" holds the list itself (BC-183).
  const list = d.do === 'reply' && (d.reply === 'thanks' || d.reply === 'hold_on' || (d.reply === 'unknown_artist' && input.question?.kind === 'choose_artist')) ? null : renderOptions(input.question);
  const include = parts.some((p) => p.kind === 'say') ? includeOf(input.question) : null;
  if (list && include) parts.push({ kind: 'include', text: list, include });
  else if (list) fixed(list);
  // A customer's message always gets an answer: a turn that found nothing to say asks again (never silent).
  if (!parts.length && d.do !== 'external') say('ask_again');
  return dedupe(parts);
}

/** The studio's own texts as they are sent: one message before the phrased ones (`first`) or after them, and the `own` ones apart. */
export function studioMessages(parts: readonly ReplyPart[], when?: 'first' | 'after'): string[] {
  const texts = parts.flatMap((p) => (p.kind === 'say' || (when && (p.kind !== 'fixed' || Boolean(p.first) !== (when === 'first'))) ? [] : [p]));
  const own = (p: ReplyPart) => p.kind === 'fixed' && Boolean(p.own);
  return [texts.filter((p) => !own(p)).map((p) => p.text).join('\n\n'), ...texts.filter(own).map((p) => p.text)].filter(Boolean);
}

const REPLY_SAY: Record<Extract<TurnDecision, { do: 'reply' }>['reply'], SayWhat> = {
  ask_again: 'ask_again',
  answer: 'answer_question',
  greeting: 'greeting',
  still_checking: 'still_checking',
  waiting_for_artist: 'waiting_for_artist',
  unknown_artist: 'unknown_artist',
  cancel_kept: 'cancel_kept',
  proof_in_review: 'proof_in_review',
  reference_saved: 'reference_saved',
  sign_form_first: 'sign_form_first',
  form_not_received: 'form_not_received',
  form_by_other: 'form_by_other',
  offer_booking: 'offer_booking',
  waitlist_place: 'waitlist_place',
  about_bot: 'about_bot',
  no_appointment: 'no_appointment',
  payment_noted: 'payment_noted',
  no_deposit_due: 'no_deposit_due',
  picture_first: 'picture_first',
  price_first: 'price_needs_details',
  haggle: 'haggle',
  hold_on: 'hold_on',
  not_now: 'not_now',
  undo: 'undo',
  thanks: 'thanks',
};

/** BC-199: a yes to the artist staff gave the appointment to. */
export const ARTIST_CHANGE_OK = 'מעולה, תודה על האישור. נתראה בתור 🖤';

/** Sensitive texts said as written (bot voice: one man, first person; Roee, 2026-12-14). */
export const PROOF_REJECTED = 'בדקתי את האסמכתא ששלחת ולא מצאתי את התשלום. אפשר לשלוח צילום ברור של ההעברה, עם התאריך והסכום?';
export const PROOF_REJECTED_LAST = 'עדיין לא מצאתי את התשלום. העברתי את זה לצוות הסטודיו, ומישהו יחזור אליך כאן בהקדם 🖤';
export const FORM_REJECTED = 'עברתי על הצהרת הבריאות, ולצערי לא אוכל לקבוע את התור הזה. מישהו מהסטודיו יחזור אליך כאן כדי להסביר 🖤';

/** A move takes the deposit along: the customer is never asked for it twice. */
export const DEPOSIT_MOVES = 'המקדמה שכבר שלחת עוברת למועד החדש, אין צורך לשלם שוב.';

/** Not Hebrew: English is the language most customers of another language read. */
export const LANGUAGE_HANDOFF = 'Thanks for your message. Someone from the studio will answer you here shortly 🖤';

function slotConfirmation(texts: BotTexts, r: NonNullable<ReplyInput['request']>): string {
  const vars = {
    ...slotVars(r.proposedStart!),
    kind: r.kind ? KIND_LABEL[r.kind] : '',
    artist: r.artistName ?? '',
    deposit: r.deposit === null ? '' : `${r.deposit} ₪`,
  };
  return [
    fillText(texts.slotConfirmation, vars),
    ...(r.moves?.stands ? [`עד שהמועד החדש נסגר, התור שלך ב${dayAndHour(r.moves.start)} נשאר.`] : []),
    ...(r.moves?.depositSent ? [DEPOSIT_MOVES] : r.deposit === null ? [] : [fillText(texts.depositNotice, vars)]),
  ].join('\n');
}

/** "שעתיים", "3 שעות", "שעה וחצי", "45 דקות". */
export function durationWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  if (h === 0) return `${m} דקות`;
  if (m === 0) return hours;
  if (m === 30) return `${hours} וחצי`;
  return `${hours} ו־${m} דקות`;
}

/** BC-193: what was paid at the consultation is said with the deposit, so the customer sees it was counted. */
function depositText(deposit: number, paid: number): string {
  if (!deposit) return '';
  if (paid >= deposit) return ` המקדמה היא ${deposit} ₪, וכבר שילמת אותה בייעוץ. היא יורדת מהמחיר הסופי.`;
  if (paid) return ` המקדמה היא ${deposit} ₪, מתוכם כבר שילמת ${paid} ₪ בייעוץ, אז נשאר ${deposit - paid} ₪. היא יורדת מהמחיר הסופי.`;
  return ` המקדמה היא ${deposit} ₪, והיא יורדת מהמחיר הסופי.`;
}

/**
 * The artist's estimate as said to the customer (B-72). The range is for the whole piece, the length is of one
 * session, and with several sessions only the first is booked now. BC-174: the deposit is of this job, and comes off its price.
 */
export function estimateText(e: NonNullable<NonNullable<ReplyInput['request']>['estimate']>, artistName: string | null): string {
  const who = artistName ? `${artistName} העריך` : 'ההערכה';
  const range = `${e.priceMin === e.priceMax ? `${e.priceMin}` : `${e.priceMin}-${e.priceMax}`} ₪`;
  const deposit = depositText(e.deposit, e.depositPaid ?? 0);
  if (e.sessions > 1)
    return `${who}: ${range} לכל העבודה (טווח, לא מחיר סופי), בערך ${e.sessions} סשנים של כ־${durationWords(e.durationMinutes)} כל אחד.${deposit} עכשיו נקבע את הסשן הראשון.`;
  return `${who}: ${range} (טווח, לא מחיר סופי), וסשן של כ־${durationWords(e.durationMinutes)}.${deposit}`;
}

/** The same `say` twice (an effect and the decision naming the same thing) is said once. */
function dedupe(parts: ReplyPart[]): ReplyPart[] {
  const seen = new Set<string>();
  return parts.filter((p) => {
    // Two questions in one message are two answers (B-35); any other goal is said once.
    const key = p.kind === 'say' ? `say:${p.what}${p.what === 'answer_question' ? `:${p.facts[0] ?? ''}` : ''}` : `fixed:${p.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
