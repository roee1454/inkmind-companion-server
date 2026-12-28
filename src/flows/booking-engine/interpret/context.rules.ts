import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { type BookingEstimate, type BookingRequestDetails, bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { slotLabel } from '../turn/question.rules.js';
import type { Focus } from '../turn/decision/decision.rules.js';
import { studioBase, studioContext, todayLabel } from '../prompts/base.rules.js';
import type { Language } from '../turn/words.rules.js';
import { calendarLines } from './model-date.rules.js';
import { type ChatLine, type InterpreterContext, lastSpeaker } from './interpretation.rules.js';

// The interpreter used to see only the bot's last message, so "כן", "ב־12 כמו קודם" and "את של שישי" had
// nothing to refer to (research 2026-12-15, root cause 2). It now reads what a receptionist would know.

const KIND = { consultation: 'consultation', session: 'tattoo session', touch_up: 'touch-up' } as const;

/** "יום שלישי 15.12.2026 23:10", the studio's clock. */
export function nowLabel(now: Date): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${todayLabel(now)} ${hh}:${mm}`;
}

/** What the bot waits for, in the words the interpreter's tie-breaks use ("a yes/no question"). */
export function waitingFor(question: BotQuestion | null, focus: Focus): string {
  if (question) {
    switch (question.kind) {
      case 'choose_kind':
        return 'the bot asked whether they want a consultation first or to go straight to the tattoo';
      case 'choose_artist':
        return question.options.length === 1
          ? `the bot introduced the only artist and asked whether he suits them (a yes/no question)`
          : 'the bot asked which artist they want (options below)';
      case 'choose_slot':
        return 'the bot offered free times and asked which suits them (options below)';
      case 'want_slot':
        return 'the bot explained the price and asked whether they would like to set an appointment (a yes/no question)';
      case 'choose_target':
        return 'the bot asked which of their appointments they mean (options below)';
      case 'confirm_slot':
        return 'the bot asked whether the proposed time suits them (a yes/no question)';
      case 'confirm_cancel':
        return question.purpose === 'reschedule'
          ? 'the bot asked them to confirm moving their appointment to another time (a yes/no question)'
          : 'the bot asked them to confirm cancelling their appointment (a yes/no question)';
      case 'artist_return':
        return 'the bot said the artist is away and asked whether they can wait until he is back (a yes/no question)';
      case 'cancel_or_move':
        return 'the customer said they cannot come; the bot asked whether to cancel the appointment or find another time (options below)';
      case 'next_session':
        return 'the bot asked whether to book the next session of their open project (a yes/no question)';
      case 'waitlist_offer':
        return 'the bot offered a time that freed up from the waiting list (a yes/no question)';
      case 'resume_request':
        return 'the bot asked whether to continue the booking they started before (yes) or start over (no)';
      case 'artist_change':
        return 'the studio gave their appointment to another artist and asked whether that is OK with them (a yes/no question; wanting the previous or another artist is a no)';
    }
  }
  if (focus?.entity === 'booking_request') {
    switch (focus.state) {
      case 'choosing_kind':
        return 'the bot asked whether they want a consultation first or to go straight to the tattoo';
      case 'choosing_artist':
        return 'the bot asked which artist they want';
      case 'collecting_details':
        return 'the bot asked for the tattoo details: what, where on the body, and about how big';
      case 'awaiting_estimate':
        return 'nothing: the artist has the details and is preparing a price estimate';
      case 'choosing_slot':
        return 'the bot asked which day and hour suit them';
      case 'awaiting_staff':
        return 'nothing: the studio is checking the time the customer asked for';
      default:
        return 'nothing open';
    }
  }
  if (focus?.entity === 'appointment' && focus.state === 'held') return 'nothing: the appointment is held until the health form and deposit are done';
  return 'nothing open';
}

export interface RequestSummary {
  state: string;
  /** B-28: who the request is for when it is not the customer. */
  participant?: string | null;
  kind: string | null;
  artistName: string | null;
  anyArtist: boolean;
  details: BookingRequestDetails;
  proposedStart: Date | null;
  estimate: Pick<BookingEstimate, 'priceMin' | 'priceMax' | 'durationMinutes'> | null;
}

/** The open request as the readers summarize it; its stored JSON read through the schemas. */
export function requestSummary(
  r: { state: string; participant: string | null; kind: string | null; staffId: string | null; anyArtist: boolean; details: unknown; proposedStart: Date | null; estimate: unknown } | null,
  artistName: string | null,
): RequestSummary | null {
  if (!r) return null;
  const { state, participant, kind, anyArtist, proposedStart } = r;
  const estimate = r.estimate === null || r.estimate === undefined ? null : bookingEstimateSchema.parse(r.estimate);
  return { state, participant, kind, artistName, anyArtist, details: bookingRequestDetailsSchema.parse(r.details ?? {}), proposedStart, estimate };
}

/** The open request, one fact a line, in English with the customer's own words kept. */
export function requestLines(r: RequestSummary | null): string[] {
  if (!r) return [];
  const d = r.details;
  return [
    `stage: ${r.state.replace(/_/gu, ' ')}`,
    ...(r.participant ? [`for: ${r.participant} (not the customer; the customer books for them)`] : []),
    ...(r.kind ? [`kind: ${KIND[r.kind as keyof typeof KIND] ?? r.kind}`] : []),
    ...(r.artistName ? [`artist: ${r.artistName}`] : r.anyArtist ? ['artist: any artist'] : []),
    ...(d.description ? [`tattoo: ${d.description}`] : []),
    ...(d.placement ? [`placement: ${d.placement}`] : []),
    ...(d.size !== undefined ? [`size: ${typeof d.size === 'number' ? `${d.size} cm` : d.size}`] : []),
    ...(d.references.length ? [`inspiration images: ${d.references.length}`] : []),
    ...(d.slotText ? [`time they mentioned earlier: ${d.slotText}`] : []),
    ...(r.proposedStart ? [`proposed time: ${slotLabel(r.proposedStart)}`] : []),
    ...(r.estimate ? [`${r.estimate.priceMin === null ? 'length:' : `artist's estimate: ${r.estimate.priceMin}-${r.estimate.priceMax} ₪,`} about ${r.estimate.durationMinutes} minutes`] : []),
  ];
}

export interface AppointmentSummary {
  start: Date;
  state: string;
  kind: string;
  artistName: string | null;
  /** B-28: who it is for when it is not the customer. */
  participant?: string | null;
}

export function appointmentLines(list: readonly AppointmentSummary[]): string[] {
  return list.map(
    (a) =>
      `${slotLabel(a.start)}: ${KIND[a.kind as keyof typeof KIND] ?? a.kind}${a.artistName ? ` with ${a.artistName}` : ''}${a.participant ? `, for ${a.participant}` : ''}, ${a.state === 'held' ? 'held (not final yet)' : 'confirmed'}`,
  );
}

export interface StatusSummary {
  deposit: { state: string; amount: number } | null;
  formPending: boolean;
  waitlist: { status: string; wantedStart: Date | null } | null;
}

const DEPOSIT: Record<string, string> = {
  awaiting_form: 'deposit: waits for the health form first',
  required: 'deposit: not paid yet',
  proof_received: 'deposit: payment proof sent, the studio is checking it',
  verified: 'deposit: paid and verified',
};

export function statusLines(s: StatusSummary): string[] {
  return [
    ...(s.deposit && DEPOSIT[s.deposit.state] ? [`${DEPOSIT[s.deposit.state]} (${s.deposit.amount} ₪)`] : []),
    ...(s.formPending ? ['health form: sent, not filled in yet'] : []),
    ...(s.waitlist
      ? [`waiting list: ${s.waitlist.status === 'offered' ? 'a freed time was offered' : 'waiting'}${s.waitlist.wantedStart ? ` for ${slotLabel(s.waitlist.wantedStart)}` : ''}`]
      : []),
  ];
}

export interface ContextInput {
  now: Date;
  language: Language;
  /** BC-120: `Settings.botContext`, the studio's own words about itself. */
  studioContext: string;
  question: BotQuestion | null;
  focus: Focus;
  request: RequestSummary | null;
  appointments: AppointmentSummary[];
  status: StatusSummary;
  artists: string[];
  faqs: string[];
  history: readonly ChatLine[];
  attachments: number;
}

/**
 * BC-084: staff wrote last, so the customer answers them, not the bot's question from before staff stepped in (a yes to
 * "שלישי ב־14:00?" is not a yes to whatever the bot had asked).
 */
export function afterStaff(bot: string): string {
  return `a staff member of the studio wrote to the customer last (the last line of <conversation>), and the customer is answering that line. Before staff stepped in: ${bot}`;
}

export function interpreterContext(c: ContextInput): InterpreterContext {
  const bot = waitingFor(c.question, c.focus);
  return {
    base: studioBase(c.now, c.language),
    studioContext: studioContext(c.studioContext),
    now: nowLabel(c.now),
    calendar: calendarLines(c.now),
    waitingFor: lastSpeaker(c.history) === 'staff' ? afterStaff(bot) : bot,
    // A link after an artist's name is for the customer, not for reading the answer.
    options: c.question?.options.map((o) => o.label.replace(/:\s+https?:\/\/\S+$/u, '')) ?? [],
    request: requestLines(c.request),
    appointments: appointmentLines(c.appointments),
    status: statusLines(c.status),
    artists: c.artists,
    faqs: c.faqs,
    conversation: [...c.history],
    attachments: c.attachments,
  };
}
