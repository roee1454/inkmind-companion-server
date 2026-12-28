import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { dayMonth, yourWords } from '../reply/text.rules.js';
import type { TurnDecision } from './decision/decision.rules.js';
import { ANY_ARTIST } from './turn.rules.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/** "יום שני 22.12 ב־12:00", in studio time (the process runs in the studio timezone). */
export function slotLabel(start: Date): string {
  const hh = String(start.getHours()).padStart(2, '0');
  const mm = String(start.getMinutes()).padStart(2, '0');
  return `יום ${HEBREW_DAYS[start.getDay()]} ${dayMonth(start)} ב־${hh}:${mm}`;
}

/** An appointment as the customer knows it: its time, and whose it is when it is not theirs (B-28). */
export function appointmentLabel(a: { start: Date; participant?: string | null }): string {
  return `${slotLabel(a.start)}${a.participant ? ` בשביל ${yourWords(a.participant)}` : ''}`;
}

/** The open question of each kind, as a fact for the phraser when the bot asks it again. */
export const OPEN_QUESTION: Record<BotQuestion['kind'], string> = {
  choose_kind: 'פגישת ייעוץ או ישר לקעקוע',
  choose_artist: 'יש לך העדפה בין המקעקעים',
  choose_slot: 'איזה מהמועדים מתאים',
  want_slot: 'האם לקבוע מועד לפגישה',
  choose_target: 'על איזה תור מדובר',
  confirm_slot: 'האם לאשר את המועד',
  confirm_cancel: 'האם לבטל את התור',
  artist_return: 'האם מתאים לחכות עד שהמקעקע יחזור',
  cancel_or_move: 'לבטל את התור או לקבוע מועד אחר',
  next_session: 'האם לקבוע את הסשן הבא בפרויקט',
  waitlist_offer: 'האם לקחת את המועד שהתפנה',
  resume_request: 'האם להמשיך את הבקשה הקודמת',
  artist_change: 'האם מתאים לו המקעקע שהתור עבר אליו',
};

export const KIND_OPTIONS: BotQuestion['options'] = [
  { label: 'פגישת ייעוץ', value: 'consultation' },
  { label: 'ישר לקעקוע', value: 'session' },
];

export interface QuestionContext {
  requestId: string | null;
  artists: { id: string; name: string; portfolioUrl?: string | null }[];
  /** Slots the code offered this turn (alternatives, or the free starts of a day the customer named). */
  offeredSlots: Date[];
  /** For a `choose_target` list: the customer's live appointments, labelled. */
  targets: { id: string; start: Date; participant?: string | null }[];
  askedAt: string;
  /** The question open before this turn: a reply that moved nothing leaves it open. */
  previous: BotQuestion | null;
  /** The slot the customer asked for when it was taken: kept with the alternatives for the waitlist (R35, R36). */
  wanted?: Date | null;
}

/**
 * What the bot is waiting for after this turn, read from what it decided and what the machines did. The
 * question is replaced every turn: an answer to an older one is not read against it.
 */
export function questionAfter(decision: TurnDecision, steps: readonly EngineStep[], ctx: QuestionContext): BotQuestion | null {
  const onRequest = ctx.requestId ? { entity: 'booking_request' as const, id: ctx.requestId } : null;
  const base = { askedAt: ctx.askedAt };
  // R6: each artist with a link to their work, never their styles.
  const artists = [
    ...ctx.artists.map((a) => ({ label: a.portfolioUrl ? `${a.name}: ${a.portfolioUrl}` : a.name, value: a.id })),
    ...(ctx.artists.length > 1 ? [{ label: 'לא משנה לי', value: ANY_ARTIST }] : []),
  ];
  const later = decision.do === 'ask' && decision.slotText ? { slotText: decision.slotText } : {};
  const slots = ctx.offeredSlots.map((s) => ({ label: slotLabel(s), value: s.toISOString() }));

  if (decision.do === 'ask') {
    switch (decision.kind) {
      case 'choose_kind':
        return { ...base, kind: 'choose_kind', target: onRequest, options: KIND_OPTIONS };
      case 'choose_artist':
        return { ...base, kind: 'choose_artist', target: onRequest, options: artists };
      case 'choose_target':
        return {
          ...base,
          kind: 'choose_target',
          target: null,
          options: ctx.targets.map((t) => ({ label: appointmentLabel(t), value: `appointment:${t.id}` })),
          ...(decision.purpose ? { purpose: decision.purpose } : {}),
          ...later,
          ...(decision.change ? { change: decision.change } : {}),
        };
      case 'cancel_or_move':
        return {
          ...base,
          ...later,
          kind: 'cancel_or_move',
          target: decision.targetId ? { entity: 'appointment', id: decision.targetId } : null,
          options: [
            { label: 'לבטל את התור', value: 'cancel' },
            { label: 'לקבוע מועד אחר', value: 'reschedule' },
          ],
        };
      case 'confirm_cancel':
        return {
          ...base,
          kind: 'confirm_cancel',
          target: decision.targetId ? { entity: 'appointment', id: decision.targetId } : null,
          options: [],
          ...(decision.purpose ? { purpose: decision.purpose } : {}),
        };
      case 'resume_request':
        return { ...base, kind: 'resume_request', target: decision.targetId ? { entity: 'booking_request', id: decision.targetId } : null, options: [] };
      case 'next_session':
        return { ...base, kind: 'next_session', target: decision.targetId ? { entity: 'project', id: decision.targetId } : null, options: [] };
      default:
        return { ...base, kind: decision.kind, target: onRequest, options: [] };
    }
  }

  // R35 while confirming a slot: the list is joined for another one, and the slot still waits for a yes.
  if (decision.do === 'join_waitlist' && ctx.previous?.kind === 'confirm_slot') return ctx.previous;
  // B-28: someone else to book for waits their turn; the open question still stands.
  if (decision.do === 'add_participant') return ctx.previous;
  // A change to a booked tattoo answers nothing that was asked, unless it was asked about the change itself.
  if (decision.do === 'change_details') return ctx.previous?.change ? null : ctx.previous;
  // Another person's request closed: the one being talked about goes on.
  if (decision.do === 'request_event' && decision.event === 'cancelled' && ctx.requestId !== decision.id) return ctx.previous;
  if (decision.do === 'reply' && decision.thenBook)
    return { ...base, kind: 'want_slot', target: onRequest, options: [], ...decision.thenBook, ...(ctx.previous?.wanted ? { wanted: ctx.previous.wanted } : {}) };
  // An answer, "ask again" or "no such artist" moves nothing: the customer still owes the same answer (R9, R24, R38).
  if (decision.do === 'reply' && steps.length === 0) return ctx.previous;
  // A reminder or nudge leaves every entity where it was: the open question still stands.
  if (decision.do === 'external' && steps.every((s) => s.from === s.to)) return ctx.previous;
  // So does a cancelled appointment while a request for something else is open (A20).
  if (decision.do === 'external' && ctx.previous?.target?.entity === 'booking_request' && !steps.some((s) => s.entity === 'booking_requests')) return ctx.previous;

  const offer = steps.find((s) => s.entity === 'waitlist' && s.effects.includes('send_offer'));
  if (offer) return { ...base, kind: 'waitlist_offer', target: { entity: 'waitlist_entry', id: offer.id }, options: [] };
  const effects = new Set(steps.filter((s) => s.entity === 'booking_requests').flatMap((s) => s.effects));
  if (effects.has('send_slot_confirmation')) return { ...base, kind: 'confirm_slot', target: onRequest, options: [] };
  if (effects.has('ask_artist_return_ok')) return { ...base, kind: 'artist_return', target: onRequest, options: [] };
  // B-09, B-10: an artist named in the same turn is taken: the list is not asked again.
  const artistTaken = steps.some((s) => s.entity === 'booking_requests' && s.event === 'artist_chosen');
  if (effects.has('list_artists') && !artistTaken) return { ...base, kind: 'choose_artist', target: onRequest, options: artists };
  if (slots.length)
    return { ...base, kind: 'choose_slot', target: onRequest, options: slots, ...(ctx.wanted ? { wanted: ctx.wanted.toISOString() } : {}) };
  const started = steps.find((s) => s.entity === 'booking_requests' && s.event === 'created' && s.to === 'choosing_kind');
  const kindChosen = steps.some((s) => s.entity === 'booking_requests' && s.event === 'kind_chosen');
  if (started && !kindChosen) return { ...base, kind: 'choose_kind', target: onRequest, options: KIND_OPTIONS };
  return null;
}
