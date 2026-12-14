import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import type { BotTexts } from '../../../domain/settings/settings.rules.js';
import type { EngineStep } from '../booking-engine.rules.js';
import type { SlotCheck } from '../slots/slot.service.js';
import type { TurnDecision } from '../turn/turn.rules.js';
import { fillText, KIND_LABEL, renderOptions, slotVars } from './text.rules.js';

// What the bot says after a turn (docs/bot-spec README): the machine decides what to say, the model only
// phrases the `say` parts, and sensitive texts (the slot confirmation, booking confirmed, payment) go out
// as the studio wrote them.

/** Things the model may phrase, each with the facts it may use. */
export type SayWhat =
  | 'greeting'
  | 'offer_booking'
  | 'ask_kind'
  | 'ask_again'
  | 'answer_question'
  | 'still_checking'
  | 'waiting_for_artist'
  | 'unknown_artist'
  | 'list_artists'
  | 'ask_artist_return'
  | 'ask_missing_details'
  | 'suggest_consultation'
  | 'sent_to_artist'
  | 'ask_slot'
  | 'offer_day_slots'
  | 'slot_taken'
  | 'slot_invalid'
  | 'checking_with_staff'
  | 'request_cancelled'
  | 'confirm_cancel'
  | 'confirm_reschedule'
  | 'choose_target'
  | 'cancel_kept'
  | 'appointment_cancelled'
  | 'cancel_needs_staff'
  | 'reschedule_opened'
  | 'send_proof'
  | 'handed_to_staff';

export type ReplyPart = { kind: 'fixed'; text: string } | { kind: 'say'; what: SayWhat; facts: string[] };

export interface ReplyInput {
  decision: TurnDecision;
  steps: readonly EngineStep[];
  slot: SlotCheck | null;
  question: BotQuestion | null;
  faqAnswer: string | null;
  /** The customer's question, in a few words, when there is no FAQ answer. */
  customerQuestion: string | null;
  texts: BotTexts;
  /** The request after the turn, for the slot confirmation and the facts of the `say` parts. */
  request: {
    kind: 'consultation' | 'session' | 'touch_up' | null;
    artistName: string | null;
    proposedStart: Date | null;
    /** The deposit this kind needs, in shekels, or null for none. */
    deposit: number | null;
    missing: string[];
    /** "ראשון–חמישי 10:00–19:00", the artist's days and hours. */
    artistHours: string | null;
  } | null;
}

const PROBLEM_FACT: Record<string, string> = {
  past: 'המועד כבר עבר',
  same_day: 'אי אפשר לקבוע לאותו יום, רק ממחר והלאה',
  beyond_horizon: 'המועד רחוק מדי, אפשר לקבוע עד כמה חודשים קדימה',
  closed: 'הסטודיו סגור במועד הזה',
  outside_hours: 'זה מחוץ לשעות העבודה של האמן',
  artist_unknown: 'לא מצאתי את האמן',
  taken: 'המועד תפוס',
};

export function planReply(input: ReplyInput): ReplyPart[] {
  const parts: ReplyPart[] = [];
  const say = (what: SayWhat, facts: string[] = []) => parts.push({ kind: 'say', what, facts });
  const fixed = (text: string) => parts.push({ kind: 'fixed', text });
  const r = input.request;
  const effects = new Set(input.steps.flatMap((s) => s.effects));
  const d = input.decision;

  if (d.do === 'handoff' || effects.has('tell_customer_staff_will_answer')) {
    say('handed_to_staff');
    return parts;
  }
  if (d.do === 'reply') {
    if (d.reply === 'answer') {
      if (input.faqAnswer) fixed(input.faqAnswer);
      else say('answer_question', input.customerQuestion ? [`השאלה: ${input.customerQuestion}`] : []);
    } else say(REPLY_SAY[d.reply]);
  }
  if (d.do === 'ask') {
    if (d.kind === 'choose_kind') say('ask_kind');
    else if (d.kind === 'choose_artist') say('list_artists');
    else if (d.kind === 'choose_target') say('choose_target');
    else if (d.kind === 'confirm_cancel') say(d.purpose === 'reschedule' ? 'confirm_reschedule' : 'confirm_cancel');
    else if (d.kind === 'confirm_slot' && r?.proposedStart) fixed(slotConfirmation(input.texts, r));
  }

  // What the machines did, in the order a customer should hear it.
  if (effects.has('switch_to_consultation')) say('suggest_consultation');
  if (effects.has('suggest_consultation')) say('suggest_consultation');
  if (effects.has('tell_sent_to_artist')) say('sent_to_artist', r?.artistName ? [`האמן: ${r.artistName}`] : []);
  if (effects.has('ask_missing_details')) say('ask_missing_details', r?.missing.length ? [`חסר: ${r.missing.join(', ')}`] : []);
  if (effects.has('list_artists') && !(d.do === 'ask' && d.kind === 'choose_artist')) say('list_artists');
  if (effects.has('ask_artist_return_ok')) say('ask_artist_return', r?.artistName ? [`האמן: ${r.artistName}`] : []);
  if (input.slot && input.slot.check !== 'ok') {
    const facts = input.slot.problem ? [PROBLEM_FACT[input.slot.problem]!] : [];
    say(input.slot.check === 'taken' || effects.has('apologize_slot_taken') ? 'slot_taken' : 'slot_invalid', facts);
  } else if (input.question?.kind === 'choose_slot' && !input.slot) say('offer_day_slots');
  if (effects.has('ask_slot') && !input.question) say('ask_slot', r?.artistHours ? [`ימים ושעות: ${r.artistHours}`] : []);
  if (effects.has('send_slot_confirmation') && r?.proposedStart) fixed(slotConfirmation(input.texts, r));
  if (effects.has('tell_checking_with_staff')) say('checking_with_staff');
  if (d.do === 'request_event' && d.event === 'cancelled') say('request_cancelled');
  if (effects.has('send_cancelled')) say('appointment_cancelled');
  if (d.do === 'appointment_event' && effects.has('hand_to_staff')) say('cancel_needs_staff');
  if (effects.has('open_reschedule_request') || effects.has('carry_requirements_to_request')) say('reschedule_opened');
  if (d.do === 'start_request' && input.question?.kind === 'choose_kind') say('ask_kind');

  const list = renderOptions(input.question);
  if (list) fixed(list);
  return dedupe(parts);
}

const REPLY_SAY: Record<Extract<TurnDecision, { do: 'reply' }>['reply'], SayWhat> = {
  ask_again: 'ask_again',
  answer: 'answer_question',
  greeting: 'greeting',
  still_checking: 'still_checking',
  waiting_for_artist: 'waiting_for_artist',
  unknown_artist: 'unknown_artist',
  cancel_kept: 'cancel_kept',
  send_proof: 'send_proof',
  offer_booking: 'offer_booking',
};

function slotConfirmation(texts: BotTexts, r: NonNullable<ReplyInput['request']>): string {
  const vars = {
    ...slotVars(r.proposedStart!),
    kind: r.kind ? KIND_LABEL[r.kind] : '',
    artist: r.artistName ?? '',
    deposit: r.deposit === null ? '' : `${r.deposit} ₪`,
  };
  const confirmation = fillText(texts.slotConfirmation, vars);
  return r.deposit === null ? confirmation : `${confirmation}\n${fillText(texts.depositNotice, vars)}`;
}

/** The same `say` twice (an effect and the decision naming the same thing) is said once. */
function dedupe(parts: ReplyPart[]): ReplyPart[] {
  const seen = new Set<string>();
  return parts.filter((p) => {
    const key = p.kind === 'say' ? `say:${p.what}` : `fixed:${p.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
