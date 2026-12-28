import { requestLines, requestSummary } from '../interpret/context.rules.js';
import { slotWordsLabel } from '../slots/slot.rules.js';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import type { AppointmentKind } from '../../../generated/prisma/enums.js';
import { bookingRequestMachine } from '../../../domain/booking-requests/machine/machine.rules.js';
import { type TemplateMessage, templateFor } from './template.rules.js';
import { SlotService } from '../slots/slot.service.js';
import { offeredAt, placeInLine } from '../../../domain/waitlist/waitlist.rules.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { renderOptions, slotVars } from './text.rules.js';
import { ArtistCards } from './rich/artist-cards.service.js';
import { artistsMessage, type RichMessage, withoutLinks } from './rich/rich.rules.js';
import { TimerScheduler } from '../timers/scheduler.service.js';
import { Injectable, Logger } from '@nestjs/common';
import { generateText, Output } from 'ai';
import { bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { botTextsSchema } from '../../../domain/settings/settings.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { parseWorkHours } from '../../../domain/staff/staff.rules.js';
import { PHRASER_THINKING } from '../../../integrations/anthropic/defaults.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { depositAmountFor } from '../booking-engine.rules.js';
import type { TurnResult } from '../turn/decision/decision.rules.js';
import { claimsCancelled, GUARD_FALLBACK, type GuardVerdict, guardPhrasing, tidyMessages } from './guard.rules.js';
import { PHRASER_EXAMPLES, PHRASER_PROMPT, TRANSLATOR_PROMPT } from '../prompts/prompts.loader.js';
import type { Language } from '../turn/words.rules.js';
import { lostInTranslation } from './translate.rules.js';
import { studioBase, studioContext, systemWithBase, todayLabel } from '../prompts/base.rules.js';
import { buildPhraserInput, formatWorkHours, mergeWorkHours, phraserOutputSchema, type PhraserOutput, type PhraserTurn } from './phrasing.rules.js';
import { LANGUAGE_HANDOFF, planReply, type ReplyInput, studioMessages } from './reply.rules.js';
import { ALREADY_CANCELLED } from './facts/booked.rules.js';
import { examplesFor } from './wording/examples.rules.js';
import { welcomeText, withoutHello } from './wording/welcome.rules.js';
import { checkIncluded } from './wording/include.rules.js';
import { CustomerFacts } from './facts/customer-facts.service.js';
import { mismatchQuestion, withAvailability } from './availability.rules.js';
import { alreadyParkedFacts, asksTheMoveItself, lookAgain, parkable, PARKED_ACK, parkedOf, PASSED_ON, PRICE_LOOK_AGAIN, priceAnswer, resumeFacts, type ParkedAsk, WILL_CHECK } from './parked.rules.js';
import { ParkedQuestionsService } from '../../../domain/conversations/parked-questions/parked-questions.service.js';

const PHRASER_TIMEOUT_MS = 15_000;
/** Messages in one reply: each one counts against WhatsApp's free messages of the month. */
const MOST_MESSAGES = 3;
/** Intents whose `question` is the main thing of the message, answered by the decision itself, not as a side question. */
const MAIN_QUESTION_INTENTS = new Set(['faq', 'question', 'ask_price', 'status', 'haggle', 'medical', 'wants_human', 'about_bot', 'complaint']);
/** Intents that ask for a change of an appointment: the question they come with is often the ask itself. */
const MOVE_INTENTS = new Set(['cancel', 'reschedule', 'change_slot', 'cant_come']);
/** Effects after which an appointment may be said to be cancelled. */
const CANCEL_EFFECTS = new Set(['send_cancelled', 'send_studio_apology', 'send_hold_expired', 'reject_appointment']);
/** Appointment effects that send the customer a studio text. */
const APPOINTMENT_NOTICES = new Set(['send_studio_apology', 'send_no_show', 'send_booking_confirmed', 'send_hold_reminder', 'send_hold_expired', 'send_reminder']);
const MISSING_LABEL = { description: 'תיאור', placement: 'מיקום בגוף', size: 'גודל משוער' } as const;

type ComposeTurn = Pick<TurnResult, 'decision' | 'steps' | 'slot' | 'question' | 'faqAnswer' | 'pin' | 'reading' | 'slotNote' | 'movedOnTo' | 'askedBefore' | 'probe'>;
type ComposeOptions = { fixedOnly?: boolean; firstReply?: boolean; previous?: string | null; conversationId?: string; history?: readonly PhraserTurn[]; pickUp?: boolean; language?: Language; textOnly?: boolean };

export interface ComposedReply {
  /** The whole reply as one text (a draft, a template, the turn's log), or null when the turn has nothing to say. */
  text: string | null;
  /** The reply as it is sent: one WhatsApp message each, in order (BC-170). Joined, they are `text`. */
  messages: string[];
  /** A pin or artist cards, sent after the messages. A `textOnly` reply (a draft, a template) has none. */
  rich?: RichMessage[];
  /** The model's text broke the output guard (X7) or the model failed: the conversation goes to staff. */
  needsStaff: boolean;
  /** The text names the artists to choose from. */
  asksArtist?: boolean;
  /** Some of the text is the model's wording; a reply of studio texts and lists only is not (C8). */
  phrased?: boolean;
  /** The approved template that says the same, for a timer message outside WhatsApp's 24-hour window. */
  template?: TemplateMessage | null;
  /** Staff take the conversation to answer this: the calendars disagree, a medical question, or parking is off (BC-087). */
  staffQuestion?: string | null;
  /** The handoff is for a medical question (BC-087): the reason staff see. */
  medical?: boolean;
  /** BC-087: questions the bot told the customer the studio will get back to them on, while it carries on. */
  parked?: ParkedAsk[];
}

/** The answer to a calendar question asked before the request reached choosing a slot (G6). */
const DAY_KEPT = 'שאלה על יום או שעה: היום שהלקוח ביקש נשמר עם הבקשה. השעות הפנויות בו נבדקות ביומן של המקעקע ומוצעות ללקוח אוטומטית ברגע שמגיעים לקביעת מועד (בקעקוע: אחרי שהמקעקע נותן הערכה של משך). זו התשובה, אין צורך לבדוק עם הסטודיו.';

const replyOf = (messages: string[]): Pick<ComposedReply, 'text' | 'messages'> => ({ messages, text: messages.join('\n\n') || null });

/** Turns what a customer turn did into the bot's message: studio texts as written, the rest phrased and guarded. */
@Injectable()
export class ResponderService {
  private readonly logger = new Logger(ResponderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly models: ModelProvider,
    private readonly timers: TimerScheduler,
    private readonly slots: SlotService,
    private readonly waitlists: WaitlistService,
    private readonly policy: ProjectPolicyService,
    private readonly parkedQuestions: ParkedQuestionsService,
    private readonly facts: CustomerFacts,
    private readonly cards: ArtistCards,
  ) {}

  /**
   * The reply. The first one of a conversation opens with the welcome, a message of its own (BC-185), except to a
   * customer who opens with a complaint.
   */
  async compose(turn: ComposeTurn, customerName: string | null, opts: ComposeOptions = {}): Promise<ComposedReply> {
    const welcome = opts.firstReply && !(turn.decision.do === 'handoff' && turn.decision.reason === 'complaint');
    const reply = await this.composeReply(turn, customerName, { ...opts, firstReply: Boolean(welcome) });
    if (!welcome || !reply.messages.length) return reply;
    return { ...reply, ...replyOf([welcomeText(turn.reading?.gender ?? null, opts.language ?? 'he'), ...reply.messages]) };
  }

  /**
   * The reply, in the customer's language: composed and checked in Hebrew, then put into English for a customer
   * who writes English (B-58). English that lost a date, an hour, a price or a link is not sent: the customer gets
   * the fixed English line and staff answer.
   */
  private async composeReply(turn: ComposeTurn, customerName: string | null, opts: ComposeOptions): Promise<ComposedReply> {
    const settings = await this.settings.get();
    const cards = opts.textOnly ? null : await this.cards.of(turn.question, opts.conversationId ?? null);
    const reply = await this.composeHebrew(cards ? { ...turn, question: withoutLinks(turn.question!) } : turn, customerName, opts, settings);
    // BC-194: a customer who is told the appointment is booked gets the map with it, without asking.
    const booked = turn.steps.some((s) => s.effects.includes('send_booking_confirmed'));
    const pin = turn.pin ?? (booked && !opts.textOnly ? await this.facts.place() : null);
    const rich: RichMessage[] = [...(pin ? [{ kind: 'location' as const, location: pin }] : []), ...(cards && reply.asksArtist ? [artistsMessage(cards, turn.question!)] : [])];
    if (rich.length && !opts.textOnly && !reply.needsStaff && !reply.medical) reply.rich = rich;
    if (opts.language !== 'en' || !reply.text) return reply;
    const english = await this.translate(reply.text, studioContext(settings.botContext), studioBase(new Date(), 'en'));
    if (!english) return { ...reply, ...replyOf([LANGUAGE_HANDOFF]), needsStaff: true, phrased: false };
    const messages = english.split(/\n{2,}/u);
    return { ...reply, ...replyOf(messages.length === reply.messages.length ? messages : [english]), phrased: true };
  }

  private async translate(hebrew: string, context: string | null, base: string): Promise<string | null> {
    try {
      const { text } = await generateText({
        model: this.models.translator(),
        system: systemWithBase(TRANSLATOR_PROMPT, context, base),
        prompt: hebrew,
        providerOptions: { anthropic: { effort: 'low' } },
        abortSignal: AbortSignal.timeout(PHRASER_TIMEOUT_MS),
      });
      const english = text.trim();
      const lost = english ? lostInTranslation(hebrew, english) : 'empty';
      if (!lost) return english;
      this.logger.warn(`translation blocked (lost: ${lost})`);
      return null;
    } catch (error) {
      this.logger.warn(`translator failed: ${String(error)}`);
      return null;
    }
  }

  private async composeHebrew(turn: ComposeTurn, customerName: string | null, opts: ComposeOptions, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ComposedReply> {
    // BC-087: a question the bot cannot answer is parked for staff and the bot goes on with the booking.
    const park = settings.parkUnknownQuestions;
    const appointment = await this.turnAppointment(turn, settings);
    const review = await this.reviewFacts(turn, settings);
    const waitlist = await this.waitlistFacts(turn);
    const d = turn.decision;
    const pureAnswer = d.do === 'reply' && d.reply === 'answer';
    // A question asked mid-booking moves nothing, so its request is the conversation's open one (BC-087).
    const resuming = (park && pureAnswer) || (d.do === 'reply' && d.reply === 'reference_saved') || (Boolean(opts.pickUp) && !turn.question);
    const request = (await this.requestFacts(turn, settings)) ?? (resuming || (d.do === 'reply' && d.reply === 'price_first') ? await this.openRequestFacts(turn, opts.conversationId ?? null, settings) : null);
    const quoted = request?.estimate ? { ...request.estimate, artistName: request.artistName } : null;
    const template = templateFor(new Set(turn.steps.flatMap((s) => s.effects)), appointment, customerName, new Date(), review, waitlist, opts.language ?? 'he', quoted);
    const withTemplate = template ? { template } : {};
    const reading = turn.reading;
    const asked = reading?.question && !MAIN_QUESTION_INTENTS.has(reading.intent) && !(MOVE_INTENTS.has(reading.intent) && asksTheMoveItself(reading.question)) ? reading.question : null;
    // G6: "are you free Tuesday?" beside the main thing is a calendar question. When this turn checked the calendar its
    // slots answer it; otherwise the day is kept and offered once a slot is asked for. Never "I'll check" (a staff handoff).
    const calendarChecked = Boolean(turn.probe || turn.slot || turn.slotNote || turn.question?.kind === 'choose_slot' || turn.question?.kind === 'confirm_slot');
    const calendarAsked = Boolean(asked && reading?.slotText && request);
    const sideQuestion = calendarAsked && calendarChecked ? null : asked;
    // Roee 2026-12-20: with the health form still missing the question is answered, and the form asked for with it.
    const answering = (d.do === 'reply' && (d.reply === 'answer' || d.reply === 'haggle' || d.reply === 'sign_form_first')) || Boolean(sideQuestion) || Boolean(reading?.otherQuestion);
    const already = park && answering && opts.conversationId ? alreadyParkedFacts(await this.parkedQuestions.open(opts.conversationId)) : [];
    const planned = withAvailability(planReply({
      decision: turn.decision,
      steps: turn.steps,
      slot: turn.slot,
      question: turn.question,
      faqAnswer: turn.faqAnswer,
      customerQuestion: reading?.question ?? null,
      otherQuestion: reading?.otherQuestion ?? null,
      sideQuestion,
      askedArtist: d.do === 'reply' && d.reply === 'unknown_artist' ? (reading?.artist ?? null) : null,
      questionAnswered: reading ? Boolean(reading.faq) && Boolean(turn.faqAnswer) : Boolean(turn.faqAnswer),
      texts: botTextsSchema.parse(settings.botTexts),
      request,
      slotNote: turn.slotNote ?? null,
      askedBefore: turn.askedBefore ?? null,
      ...(turn.movedOnTo !== undefined ? { movedOnTo: turn.movedOnTo } : {}),
      pickUp: opts.pickUp ?? false,
      answerFacts: answering ? [...(calendarAsked && !calendarChecked ? [DAY_KEPT] : []), ...already, ...(await this.facts.forAnswer(opts.conversationId ?? null, request, settings))] : [],
      resumeFlow: resuming ? resumeFacts(turn.question, request) : null,
      priceAsked: reading?.intent === 'ask_price',
      inviteBooking: d.do === 'reply' && (d.reply === 'answer' || d.reply === 'haggle') && !request && !turn.question && (await this.facts.nothingOpen(opts.conversationId ?? null)),
      project: await this.projectFacts(turn),
      resume: await this.resumeFacts(turn),
      review,
      waitlist,
      appointment,
      about: await this.aboutAppointment(turn),
      standing: d.do === 'request_event' && d.event === 'cancelled' ? await this.facts.standing(d.id) : [],
      studioHours: await this.studioHours(),
    }), turn.probe, { faqAnswer: turn.faqAnswer, missing: request?.missing ?? [] });
    // With staff in control only studio texts go out; nothing is phrased in the bot's own words.
    const parts = opts.fixedOnly ? planned.filter((p) => p.kind !== 'say') : planned;
    const fixed = parts.flatMap((p) => (p.kind === 'say' ? [] : [p.text]));
    const asks = turn.question?.kind === 'choose_artist' && (parts.some((p) => p.kind === 'include') || fixed.includes(renderOptions(turn.question) ?? '') || (d.do === 'reply' && d.reply === 'unknown_artist')) ? { asksArtist: true } : {};
    const says = parts.filter((p) => p.kind === 'say');
    if (!says.length) return { ...replyOf(studioMessages(parts)), needsStaff: false, ...asks, ...withTemplate };

    const history = opts.history ?? [];
    const list = parts.find((p) => p.kind === 'include');
    const open = request ?? (await this.openRequestFacts(turn, opts.conversationId ?? null, settings));
    const booking = open?.known ?? [];
    const today = todayLabel(new Date());
    // What the studio gave may be said, its own context included (BC-120); what the customer wrote may be said back as a date, an hour or a size (BC-053).
    const facts = [...says.flatMap((p) => p.facts), ...fixed, ...(list?.include.days.flatMap((d) => d.times) ?? []), ...(customerName ? [customerName] : []), ...history.filter((h) => h.from === 'bot').map((h) => h.text), today, ...booking, settings.botContext];
    const said = history.filter((h) => h.from === 'customer').map((h) => h.text);
    // What staff wrote in the chat, likewise: an amount they named there is not the artist's estimate (BC-089).
    const staffSaid = history.filter((h) => h.from === 'staff').map((h) => h.text);
    const prompt = buildPhraserInput(parts, { customerName, gender: reading?.gender ?? null, firstReply: opts.firstReply ?? false, history, booking, examples: examplesFor(says.map((p) => p.what), PHRASER_EXAMPLES) });
    const [context, base] = [studioContext(settings.botContext), studioBase(new Date(), opts.language ?? 'he')];
    // Only the machines cancel: a text that says so without them would leave the customer with an appointment they think is gone.
    const cancelled = turn.steps.some((s) => s.effects.some((e) => CANCEL_EFFECTS.has(e))) || facts.some((f) => f.startsWith(ALREADY_CANCELLED));
    const included = (text: string) => (list ? checkIncluded(text, list.include, said.at(-1)) : { missing: false, wrong: null });
    const guard = (text: string): GuardVerdict => {
      const claim = cancelled ? null : claimsCancelled(text);
      if (claim) return { ok: false, reason: 'cancelled', found: claim };
      const { wrong } = included(text);
      return wrong ? { ok: false, reason: 'slot', found: wrong } : guardPhrasing(text, facts, [...said, ...staffSaid]);
    };
    // The studio's own texts go out as written, one message before the model's and one after them.
    const [lead, after] = [studioMessages(parts, 'first'), studioMessages(parts, 'after')];
    const attempt = async (input: string) => {
      const out = await this.phrase(input, context, base);
      const room = Math.max(1, MOST_MESSAGES - (opts.firstReply ? 1 : 0) - lead.length - after.length);
      const written = opts.firstReply ? withoutHello(out?.messages ?? []) : (out?.messages ?? []);
      const messages = tidyMessages(written, room);
      const phrased = messages.join('\n\n');
      return { out, messages, phrased, verdict: phrased ? guard(phrased) : null };
    };
    let { out, messages, phrased, verdict } = await attempt(prompt);
    // One more try before the fallback: the model is told what it may not say (a number or a price not in the facts).
    if (verdict && !verdict.ok) {
      this.logger.warn(`phrasing blocked, retrying (${verdict.reason}: ${verdict.found})`);
      ({ out, messages, phrased, verdict } = await attempt(`${prompt}\n\nבניסיון הקודם כתבת "${verdict.found}", וזה לא מופיע בעובדות. כתוב שוב בלי זה.`));
    }
    if (!verdict?.ok) {
      if (verdict) this.logger.warn(`phrasing blocked (${verdict.reason}: ${verdict.found})`);
      return { ...replyOf([GUARD_FALLBACK]), needsStaff: true, ...withTemplate };
    }
    // Root cause 4 of the live test: "I'll check with the studio" was said and nobody was told.
    const answered = says.some((p) => p.what === 'answer_question' || p.what === 'haggle');
    // A calendar question the calendar answered (BC-085), or kept for the slot stage, is never a promise to check.
    const calendarAnswered = (calendarAsked && !calendarChecked) || (Boolean(turn.probe) && !reading?.otherQuestion);
    const customerAsked = [reading?.question, reading?.otherQuestion].flatMap((q) => (q?.trim() ? [q.trim()] : []));
    // What the engine did itself is no question for staff, however the model marked it; a health question always is.
    const handled = !answering && (d.do === 'appointment_event' || d.do === 'request_event' || d.do === 'check_slot' || d.do === 'proof' || d.do === 'join_waitlist' || d.do === 'waitlist_event' || d.do === 'change_details' || d.do === 'artist_change_ok' || d.do === 'ask');
    // BC-181: a price alone is never for staff. Once the artist has the request, "I'm asking them" is simply true.
    const priceOnly = reading?.intent === 'ask_price' && !reading.otherQuestion;
    const artistHasIt = open?.state === 'awaiting_estimate' || says.some((p) => p.what === 'sent_to_artist');
    const forStaff = () => {
      const promisedWords = answered && WILL_CHECK.test(phrased);
      const marked = (out!.parked ?? []).filter((m) => (!handled && !priceOnly) || m.topic === 'health');
      return {
        promisedWords,
        marks: calendarAnswered ? [] : parkedOf(marked, { promisedWords: promisedWords && !priceOnly, asked: customerAsked, park }),
        price: priceOnly && !artistHasIt && WILL_CHECK.test(phrased),
      };
    };
    let staff = forStaff();
    // BC-181: before anything goes to staff the model looks again, since the answer is often in what it was given.
    if (staff.price || (staff.marks.length && !staff.marks.some((m) => m.topic === 'health') && turn.probe?.kind !== 'mismatch')) {
      const again = await attempt(`${prompt}\n\n${staff.price ? PRICE_LOOK_AGAIN : lookAgain(staff.marks.map((m) => m.question))}`);
      if (again.verdict?.ok) ({ out, messages, phrased } = again);
      staff = forStaff();
      if (staff.price) [messages, phrased] = [[priceAnswer(open)], priceAnswer(open)];
    }
    const { marks, promisedWords } = staff;
    const medical = marks.some((m) => m.topic === 'health');
    // The list goes out as code writes it only when the model's sentence lost a choice.
    if (list && included(phrased).missing) messages = [...messages, list.text];
    // BC-085: the calendars disagree, the one calendar question staff answer.
    if (turn.probe?.kind === 'mismatch') return { ...replyOf([...lead, ...messages, ...after]), needsStaff: false, phrased: true, staffQuestion: mismatchQuestion(turn.probe), ...asks, ...withTemplate };
    // A medical question goes to a person whatever else is open: the customer hears that staff have it, nothing more.
    if (medical) return { ...replyOf([botTextsSchema.parse(settings.botTexts).staffHoldAck]), needsStaff: false, phrased: false, staffQuestion: marks.find((m) => m.topic === 'health')!.question, medical: true, ...withTemplate };
    // Parking off: the promise is kept by staff taking the conversation (Roee, 2026-12-14).
    if (marks.length && !park) return { ...replyOf([...lead, ...messages, ...after]), needsStaff: false, phrased: true, staffQuestion: marks.map((m) => m.question).join(' / '), ...asks, ...withTemplate };
    // The customer must hear that staff have the question: the fixed line when the phrasing forgot to say it.
    const ack = marks.length && !promisedWords && !PASSED_ON.test(phrased) ? [PARKED_ACK] : [];
    return { ...replyOf([...lead, ...ack, ...messages, ...after]), needsStaff: false, phrased: true, ...asks, ...(marks.length ? { parked: parkable(marks) } : {}), ...withTemplate };
  }

  private async phrase(prompt: string, context: string | null, base: string): Promise<PhraserOutput | null> {
    try {
      const { output } = await generateText({
        model: this.models.phraser(),
        // The instructions, the voice examples and the studio's context come first and are the same every turn, so a long enough prompt is cached by Gemini itself.
        system: systemWithBase(PHRASER_PROMPT, context, base),
        prompt,
        output: Output.object({ schema: phraserOutputSchema }),
        providerOptions: { google: { thinkingConfig: { thinkingLevel: PHRASER_THINKING } } },
        abortSignal: AbortSignal.timeout(PHRASER_TIMEOUT_MS),
      });
      return output;
    } catch (error) {
      this.logger.warn(`phraser failed: ${String(error)}`);
      return null;
    }
  }

  /** The studio's days and hours: for each day, from the earliest artist start to the latest end. */
  private async studioHours(): Promise<string | null> {
    const staff = await this.prisma.staff.findMany({ where: { active: true }, select: { workHours: true } });
    return formatWorkHours(mergeWorkHours(staff.map((s) => parseWorkHours(s.workHours))));
  }

  /** The request the turn was about, as the facts a reply may state. */
  private async requestFacts(turn: Pick<TurnResult, 'decision' | 'steps' | 'question'>, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['request']> {
    const id =
      turn.steps.find((s) => s.entity === 'booking_requests')?.id ??
      (turn.question?.target?.entity === 'booking_request' ? turn.question.target.id : null) ??
      ('id' in turn.decision && turn.decision.do !== 'appointment_event' && turn.decision.do !== 'change_details' && turn.decision.do !== 'artist_change_ok' ? turn.decision.id : null);
    return id ? this.requestById(id, turn, settings) : null;
  }

  /** The conversation's open request (BC-087): where a question asked mid-booking goes back to. */
  private async openRequestFacts(turn: Pick<TurnResult, 'steps'>, conversationId: string | null, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['request']> {
    if (!conversationId) return null;
    const open = await this.prisma.bookingRequest.findFirst({
      where: { conversationId, state: { notIn: [...bookingRequestMachine.final] } },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    return open ? this.requestById(open.id, turn, settings) : null;
  }

  private async requestById(id: string, turn: Pick<TurnResult, 'steps'>, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['request']> {
    const r = await this.prisma.bookingRequest.findUnique({ where: { id }, include: { staff: { select: { name: true, workHours: true } } } });
    if (!r) return null;
    const details = bookingRequestDetailsSchema.parse(r.details ?? {});
    return {
      state: r.state,
      participant: r.participant,
      kind: r.kind,
      artistName: r.staff?.name ?? null,
      proposedStart: r.proposedStart,
      ...(await this.depositFacts(r, settings)),
      inspirationPictures: details.references.length,
      missing: (['description', 'placement', 'size'] as const).filter((k) => details[k] === undefined).map((k) => MISSING_LABEL[k]),
      artistHours: r.staff ? formatWorkHours(parseWorkHours(r.staff.workHours)) : null,
      artistBackOn: await this.backOn(turn, r.staffId),
      estimate: r.estimate === null ? null : bookingEstimateSchema.parse(r.estimate),
      staffRejectionReason: r.staffRejectionReason,
      // BC-097: the whole booking as it stands now, for the phraser to read behind its goals.
      known: requestLines(requestSummary({ ...r, details: { ...details, ...(details.slotText ? { slotText: slotWordsLabel(details.slotText) } : {}) } }, r.staff?.name ?? null)),
    };
  }

  /** What is still to pay for the request. A move takes the appointment's deposit along as it stands (A15). */
  private async depositFacts(r: { kind: AppointmentKind | null; estimate: unknown; replacesAppointmentId: string | null }, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<Pick<NonNullable<ReplyInput['request']>, 'deposit' | 'moves'>> {
    // A form may still be needed; the amount is what the customer is told either way.
    const amount = r.kind ? depositAmountFor(r.kind, r.estimate === null ? null : bookingEstimateSchema.parse(r.estimate), settings.depositConsultation) : null;
    const old = r.replacesAppointmentId ? await this.prisma.appointment.findUnique({ where: { id: r.replacesAppointmentId }, include: { deposit: { select: { state: true, amount: true } } } }) : null;
    if (!old) return { deposit: amount, moves: null };
    const depositSent = old.deposit?.state === 'verified' || old.deposit?.state === 'proof_received';
    const owed = old.deposit?.state === 'required' || old.deposit?.state === 'awaiting_form' ? old.deposit.amount : amount;
    return { deposit: depositSent ? null : owed, moves: { start: old.startTime, stands: appointmentMachineState(old) === 'confirmed', depositSent } };
  }

  /** The appointment a question or a change of this turn is about, in one line. */
  private async aboutAppointment({ decision: d }: Pick<TurnResult, 'decision'>): Promise<string | null> {
    const id = d.do === 'appointment_event' || d.do === 'change_details' ? d.id : d.do === 'ask' && (d.kind === 'confirm_cancel' || d.kind === 'cancel_or_move') ? d.targetId : null;
    return id ? this.facts.appointment(id) : null;
  }

  /** The waitlist entry the turn is about: place in line (W1, W2) and the slot waited for or offered (W3). */
  private async waitlistFacts(turn: Pick<TurnResult, 'decision' | 'steps'>): Promise<ReplyInput['waitlist']> {
    const d = turn.decision;
    const id =
      turn.steps.find((s) => s.entity === 'waitlist')?.id ??
      (d.do === 'reply' ? d.waitlistId : d.do === 'waitlist_event' ? d.id : undefined);
    if (!id) return null;
    const e = await this.prisma.waitlistEntry.findUnique({
      where: { id },
      include: { offeredStaff: { select: { name: true } }, offeredAppointment: { include: { staff: { select: { name: true } } } }, preferredStaff: { select: { name: true } }, currentAppointment: { select: { startTime: true } } },
    });
    if (!e) return null;
    const live = e.status === 'watching' || e.status === 'offered';
    const offer = e.status === 'offered' || e.status === 'customer_accepted';
    const start = offer ? offeredAt(e) : e.wantedStart;
    return {
      place: live ? placeInLine(e, await this.waitlists.active()) : null,
      start,
      // B-70: an offer at another hour than the one asked for is not said as "exactly the slot you waited for".
      asked: start && e.wantedStart && start.getTime() !== e.wantedStart.getTime() ? e.wantedStart : null,
      artistName: (offer ? e.offeredStaff?.name : null) ?? e.offeredAppointment?.staff?.name ?? e.preferredStaff?.name ?? null,
      keeps: e.currentAppointment?.startTime ?? null,
    };
  }

  /** A23: the review links, when a review request is said. */
  private async reviewFacts(turn: Pick<TurnResult, 'steps'>, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['review']> {
    if (!turn.steps.some((s) => s.effects.includes('send_review_request'))) return null;
    const { easyReviewLink } = await this.policy.resolved();
    return { studioName: settings.studioName.trim() || 'הסטודיו', googleReviewLink: settings.googleReviewLink?.trim() || null, easyReviewLink };
  }

  /** R4, A24: the open project whose next session the bot offers. */
  private async projectFacts(turn: Pick<TurnResult, 'decision' | 'steps'>): Promise<ReplyInput['project']> {
    const d = turn.decision;
    const healed = turn.steps.find((s) => s.effects.includes('offer_next_session'));
    const projectId = d.do === 'ask' && d.kind === 'next_session' ? d.targetId : healed ? (await this.prisma.appointment.findUnique({ where: { id: healed.id }, select: { projectId: true } }))?.projectId : null;
    if (!projectId) return null;
    const p = await this.prisma.project.findUnique({ where: { id: projectId }, include: { primaryStaff: { select: { name: true } } } });
    return p ? { title: p.title, artistName: p.primaryStaff?.name ?? null, firstSession: p.stage === 'consultation_done' } : null;
  }

  /** R50: what the abandoned request had, when the bot offers to continue it. */
  private async resumeFacts(turn: Pick<TurnResult, 'decision'>): Promise<ReplyInput['resume']> {
    const d = turn.decision;
    if (d.do !== 'ask' || d.kind !== 'resume_request' || !d.targetId) return null;
    const r = await this.prisma.bookingRequest.findUnique({ where: { id: d.targetId }, include: { staff: { select: { name: true } } } });
    if (!r) return null;
    const kind = r.kind === 'consultation' ? 'ייעוץ' : r.kind === 'session' ? 'קעקוע' : null;
    return { kind, artistName: r.staff?.name ?? null, description: bookingRequestDetailsSchema.parse(r.details ?? {}).description ?? null };
  }

  /** R8: the date an away artist is back, when the turn asks the customer about it. */
  private async backOn(turn: Pick<TurnResult, 'steps'>, staffId: string | null): Promise<string | null> {
    if (!staffId || !turn.steps.some((s) => s.effects.includes('ask_artist_return_ok'))) return null;
    const back = await this.slots.awayUntil(staffId);
    return back ? slotVars(back).date : null;
  }

  /** The appointment this turn created or has something to tell about, with what the customer must do to keep it. */
  private async turnAppointment(turn: Pick<TurnResult, 'steps' | 'decision'>, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['appointment']> {
    const step = turn.steps.find((s) => s.entity === 'appointments' && (s.event === 'created' || s.effects.some((e) => APPOINTMENT_NOTICES.has(e))));
    // A proof sent before the form was signed: the reply carries the form link again (D3).
    // Also a form just signed, after which the deposit is asked for (H4).
    const unsigned = turn.steps.find((s) => s.entity === 'deposits' && (s.effects.includes('remind_to_sign') || s.effects.includes('send_payment_details')));
    const asked = turn.decision.do === 'reply' ? turn.decision.appointmentId : undefined;
    const appointmentId = step?.id ?? asked ?? (unsigned && (await this.prisma.deposit.findUnique({ where: { id: unsigned.id }, select: { appointmentId: true } }))?.appointmentId);
    if (!appointmentId) return null;
    const a = await this.prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      include: { staff: { select: { name: true } }, customer: { select: { healthDeclarationDate: true } } },
    });
    const created = step?.event === 'created';
    const [open, deposit, deadline, origin] = await Promise.all([
      this.prisma.healthForm.findFirst({ where: { appointmentId: a.id, state: { in: ['sent', 'staff_review'] } }, select: { token: true, state: true } }),
      this.prisma.deposit.findUnique({ where: { appointmentId: a.id }, select: { amount: true, state: true } }),
      step?.effects.includes('send_hold_reminder') ? this.timers.holdDeadline(a.id) : null,
      created ? this.prisma.bookingRequest.findUnique({ where: { appointmentId: a.id }, select: { replacesAppointmentId: true } }) : null,
    ]);
    const form = open?.state === 'sent' ? open : null;
    const moved = Boolean(origin?.replacesAppointmentId);
    const validity = settings.healthDeclarationValidityMonths;
    return {
      participant: a.participant,
      kind: a.kind,
      artistName: a.staff?.name ?? null,
      start: a.startTime,
      formLink: form ? healthFormLink(settings.healthDeclarationFormUrl, form.token) : null,
      deposit: deposit?.state === 'required' ? deposit.amount : null,
      paymentInstructions: settings.paymentInstructions,
      hoursLeft: deadline ? Math.max(1, Math.round((deadline.getTime() - Date.now()) / 3_600_000)) : null,
      // H1: a new appointment that needs no form, because the last one is still valid: until when.
      formValidUntil:
        created && !moved && !open && !a.participant && a.customer.healthDeclarationDate && validity >= 0 ? addMonths(a.customer.healthDeclarationDate, validity) : null,
      checking: !moved || appointmentMachineState(a) !== 'held' ? null : open?.state === 'staff_review' ? 'form' : !open && deposit?.state === 'proof_received' ? 'payment' : null,
    };
  }
}

function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setMonth(out.getMonth() + months);
  return out;
}

/**
 * The studio's health form with the form's token, so the submission is matched to it (H5). A URL with
 * `{token}` takes it there (a Google Form prefills a hidden question that way); any other gets `?token=`.
 */
function healthFormLink(formUrl: string | null, token: string): string | null {
  if (!formUrl) return null;
  if (formUrl.includes('{token}')) return formUrl.replaceAll('{token}', encodeURIComponent(token));
  const url = new URL(formUrl);
  url.searchParams.set('token', token);
  return url.toString();
}
