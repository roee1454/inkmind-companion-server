import { Injectable } from '@nestjs/common';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { type BotQuestion, quickAnswer, readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { DepositLedgerService } from '../../../domain/payments/deposit-ledger.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { type Interpretation, NOT_UNDERSTOOD } from '../interpret/interpretation.rules.js';
import { InterpreterService } from '../interpret/interpreter.service.js';
import { inWeekOf, preferPartOfDay, readSlotWords, withSameHour } from '../slots/slot.rules.js';
import { type SlotCheck, SlotService } from '../slots/slot.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { WaitlistTurns } from '../waitlist/turns.service.js';
import { questionAfter } from './question.rules.js';
import { isBigPiece, mergeDetails, requestFacts, slotMinutes } from './request.rules.js';
import { decideTurn, pickFocus, type RequestData, type TurnDecision, type TurnResult } from './turn.rules.js';

const LIVE = ['pending', 'confirmed'] as const;
/** Project stages that wait for a (next) session to be booked (R4). */
const AWAITING_SESSION = ['quoted', 'in_progress'] as const;
/** At most this many starts of a named day are offered as a numbered list. */
const MAX_DAY_OPTIONS = 6;
/** A20: for this many days after the studio cancelled, a customer who does not want another time goes to staff. */
const STUDIO_CANCEL_DAYS = 14;
/** R50: an abandoned request is offered again for this many days. */
const RESUME_DAYS = 30;

export type { TurnResult } from './turn.rules.js';

/** A slot checked against the calendar; with any artist (R10), the artist free at that time. */
type CheckedSlot = { start: Date; check: SlotCheck; staffId?: string };

interface Ctx {
  conversationId: string;
  customerId: string;
  /** The held or confirmed appointment the turn is about, and the open request, for joining the waitlist. */
  appointmentId: string | null;
  openRequestId: string | null;
  artists: { id: string; name: string; portfolioUrl: string | null }[];
  staffApproval: boolean;
  now: Date;
  /** Filled while executing: slots offered as a numbered list, and the slot check. */
  offered: Date[];
  slot: SlotCheck | null;
}

/**
 * One customer turn in the new engine: read the message (without the model when it is a bare answer to
 * the open question), decide one action, run it through the machines, store the next question and log it.
 */
/** The reason the app shows on a handed-over conversation (its staffReasonLabel); asking for a person has none of its own. */
const HANDOFF_REASON = { wants_human: 'customer_asked_for_human', medical: 'consultation_alert', unclear: 'unhandled_query' } as const;

@Injectable()
export class TurnService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly interpreter: InterpreterService,
    private readonly slots: SlotService,
    private readonly requests: BookingRequestsService,
    private readonly questions: BotQuestionService,
    private readonly log: BotTurnLogService,
    private readonly settings: SettingsService,
    private readonly ledger: DepositLedgerService,
    private readonly waitlists: WaitlistService,
    private readonly waitlistTurns: WaitlistTurns,
    private readonly notifications: NotificationsService,
  ) {}

  async handle(input: {
    conversationId: string;
    messageId: string | null;
    text: string;
    lastBotMessage: string | null;
    now?: Date;
    /** Files (photos, documents) the customer sent with this turn, by message id. */
    mediaIds?: string[];
  }): Promise<TurnResult> {
    const mediaIds = input.mediaIds ?? [];
    const now = input.now ?? new Date();
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: input.conversationId },
      select: { id: true, customerId: true, botQuestion: true, customer: { select: { name: true } } },
    });
    const [openRequest, appointmentRows, artists, settings, lastTurn, faqs] = await Promise.all([
      this.requests.openFor(conversation.customerId),
      this.prisma.appointment.findMany({
        where: { customerId: conversation.customerId, status: { in: [...LIVE] }, startTime: { gte: now } },
        orderBy: { startTime: 'asc' },
        select: { id: true, status: true, cancelledBy: true, startTime: true },
      }),
      this.prisma.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } }),
      this.settings.get(),
      this.prisma.botTurn.findFirst({ where: { conversationId: input.conversationId }, orderBy: { createdAt: 'desc' }, select: { decision: true } }),
      this.prisma.faq.findMany({ orderBy: { createdAt: 'asc' }, select: { question: true, answer: true } }),
    ]);
    const appointments = appointmentRows.map((a) => ({ id: a.id, state: appointmentMachineState(a), start: a.startTime }));
    const focus = pickFocus({ openRequest: openRequest && { id: openRequest.id, state: openRequest.state }, appointments });
    const question = readBotQuestion(conversation.botQuestion);
    const deposit =
      focus?.entity === 'appointment'
        ? await this.prisma.deposit.findUnique({ where: { appointmentId: focus.id }, select: { id: true, state: true, amount: true } })
        : null;
    const textless = !input.text.trim();
    const quick = quickAnswer(question, input.text);
    const reading: Interpretation | null = quick || textless
      ? null
      : await this.interpreter.interpret(input.text, {
          waitingFor: focus ? `${focus.entity.replace('_', ' ')}: ${focus.state.replace('_', ' ')}` : 'nothing open',
          lastBotMessage: input.lastBotMessage,
          options: question?.options.map((o) => o.label) ?? [],
          artists: artists.map((a) => a.name),
          faqs: faqs.map((f) => f.question),
        });
    const waitlist = await this.waitlists.activeFor(conversation.customerId);
    const wanted = reading?.intent === 'waitlist' ? this.wantedStart(reading.slotText, question, now) : null;
    const lastDecision = lastTurn?.decision as { do?: string; reply?: string } | null;
    const decision = decideTurn({
      focus,
      appointments,
      question,
      quick,
      // A bare answer is read against the open question first; the reading is not looked at.
      reading: reading ?? NOT_UNDERSTOOD,
      unclearStreak: lastDecision?.do === 'reply' && lastDecision.reply === 'ask_again' ? 1 : 0,
      artists,
      media: mediaIds.length,
      textless,
      deposit,
      formPending: focus?.entity === 'appointment' && (await this.prisma.healthForm.count({ where: { appointmentId: focus.id, state: 'sent' } })) > 0,
      openProject: focus ? null : await this.openProject(conversation.customerId, now),
      abandoned: focus ? null : await this.abandoned(conversation.customerId, now),
      studioCancelled:
        focus?.entity === 'booking_request' &&
        (await this.prisma.appointment.count({
          where: { customerId: conversation.customerId, status: 'cancelled', cancelledBy: 'studio', updatedAt: { gte: new Date(now.getTime() - STUDIO_CANCEL_DAYS * 86_400_000) } },
        })) > 0,
      waitlist: waitlist && { id: waitlist.id },
      wanted,
    });

    const ctx: Ctx = {
      conversationId: input.conversationId,
      customerId: conversation.customerId,
      appointmentId: focus?.entity === 'appointment' ? focus.id : null,
      openRequestId: openRequest?.id ?? null,
      artists,
      staffApproval: settings.staffApprovalBeforeHold,
      now,
      offered: [],
      slot: null,
    };
    // The slot is checked before the transaction: the calendar reads go through their own client.
    const preSlot = await this.slotBeforeRun(decision, openRequest?.id ?? null, ctx);

    const { result, steps } = await this.engine.run(async (tx, steps) => {
      if (decision.do === 'proof' && deposit && focus?.entity === 'appointment') await this.proof(tx, steps, focus.id, deposit, mediaIds, now);
      else if (mediaIds.length && openRequest) await this.requests.addReferences(tx, openRequest.id, await this.mediaKeys(tx, mediaIds));
      const requestId = await this.execute(tx, steps, decision, ctx, preSlot);
      const next = questionAfter(decision, steps, {
        requestId: requestId ?? (decision.do === 'ask' ? null : (openRequest?.id ?? null)),
        artists,
        offeredSlots: ctx.offered,
        targets: appointments,
        askedAt: now.toISOString(),
        previous: question,
        wanted: ctx.slot?.check === 'taken' ? (preSlot?.start ?? null) : null,
      });
      await this.questions.set(tx, input.conversationId, next);
      const turnId = await this.log.record(tx, {
        conversationId: input.conversationId,
        messageId: input.messageId,
        focus,
        question,
        interpretation: reading,
        decision,
        costUsd: null,
      });
      return { next, turnId };
    });
    const asked = [reading?.faq, ...(reading?.otherFaqs ?? [])].filter((n): n is number => typeof n === 'number');
    const answers = [...new Set(asked)].map((n) => faqs[n - 1]?.answer).filter((a): a is string => Boolean(a));
    const faqAnswer = answers.length ? answers.join('\n\n') : null;
    if (decision.do === 'reply' && decision.reply === 'send_proof' && deposit) await this.paidWithoutProof(input.conversationId, conversation.customer.name);
    return { turnId: result.turnId, decision, steps, slot: ctx.slot, question: result.next, faqAnswer, reading };
  }

  /** D2: "I paid" with no photo: staff are told to look, since the money may have come in another way. */
  private async paidWithoutProof(conversationId: string, name: string | null): Promise<void> {
    await this.notifications
      .create({
        title: 'לקוח אומר ששילם מקדמה',
        message: `${name || 'לקוח'} כתב/ה ששילם/ה את המקדמה, בלי צילום. הבוט ביקש צילום; כדאי לבדוק אם הכסף הגיע.`,
        type: 'info',
        link: `/conversations/${conversationId}`,
      })
      .catch(() => null);
  }

  /** Resolves the slot a decision names, and checks it against the calendar, outside the transaction. */
  private async slotBeforeRun(decision: TurnDecision, openRequestId: string | null, ctx: Ctx) {
    if (decision.do === 'waitlist_event' && decision.event === 'accepted') return this.waitlistTurns.checkOffer(decision.id, ctx.customerId, ctx.now);
    const id = decision.do === 'check_slot' || decision.do === 'request_event' ? decision.id : openRequestId;
    if (!id) return null;
    const request = await this.prisma.bookingRequest.findUnique({ where: { id } });
    // R10: no artist chosen: every active artist, and the slot takes the first one free.
    const staffIds = request?.staffId ? [request.staffId] : request?.anyArtist ? ctx.artists.map((a) => a.id) : [];
    if (!request || !staffIds.length) return null;
    const minutes = slotMinutes(request.estimate);
    const base = { durationMinutes: minutes, requestId: id, customerId: ctx.customerId, now: ctx.now };
    const check = async (start: Date) => {
      const { staffId, ...c } = await this.slots.checkAmong(staffIds, { ...base, start });
      return { start, check: c, ...(staffId && !request.staffId ? { staffId } : {}) };
    };

    if (decision.do === 'request_event' && decision.event === 'slot_confirmed' && request.proposedStart) return check(request.proposedStart);

    const said = decision.do === 'check_slot' ? decision.text : decision.do === 'request_event' ? (decision.slotText ?? null) : null;
    const text = said ? withSameHour(said, request.proposedStart) : null;
    const start = decision.do === 'check_slot' && decision.start ? new Date(decision.start) : null;
    if (start) return check(start);
    if (!text) return null;
    const words = inWeekOf(readSlotWords(text, ctx.now), text, request.proposedStart, ctx.now);
    if (words.kind === 'exact') return check(words.start);
    if (words.kind === 'day' || words.kind === 'choices') {
      const free = await this.slots.freeOnDaysAmong(staffIds, { ...base, dates: words.kind === 'day' ? [words.date] : words.dates });
      ctx.offered = preferPartOfDay(free, words.kind === 'day' ? words.timeOfDay : undefined)
        .slice(0, MAX_DAY_OPTIONS)
        .sort((a, b) => a.getTime() - b.getTime());
    }
    return null;
  }

  /** Runs the decision; returns the id of the request it opened, if any. */
  private async execute(
    tx: Tx,
    steps: EngineStep[],
    d: TurnDecision,
    ctx: Ctx,
    slot: CheckedSlot | null,
  ): Promise<string | null> {
    switch (d.do) {
      case 'start_request': {
        const request = await this.engine.startRequest(tx, steps, {
          customerId: ctx.customerId,
          conversationId: ctx.conversationId,
          ...(d.data.details ? { details: mergeDetails(null, d.data.details) } : {}),
        });
        if (d.data.kind) await this.requestEvent(tx, steps, request.id, 'kind_chosen', d.data, ctx);
        return request.id;
      }
      case 'start_next_session':
        return this.startNextSession(tx, steps, d.projectId, ctx);
      case 'resume_request':
        return this.resume(tx, steps, d.fromId, ctx);
      case 'join_waitlist':
        await this.waitlistTurns.join(tx, steps, { customerId: ctx.customerId, start: new Date(d.start), appointmentId: ctx.appointmentId, openRequestId: ctx.openRequestId, now: ctx.now });
        return null;
      case 'waitlist_event': {
        // A taken offer whose slot went meanwhile stays offered; its timer passes it on (W7).
        if (d.event === 'accepted' && slot?.check.check !== 'ok') {
          ctx.slot = slot?.check ?? null;
          return null;
        }
        const r = await this.engine.waitlist(tx, steps, d.id, d.event, 'customer');
        return r.ok && d.event === 'accepted' && slot ? this.waitlistTurns.take(tx, steps, d.id, slot.start, ctx.conversationId) : null;
      }
      case 'request_event':
        await this.requestEvent(tx, steps, d.id, d.event, d.data, ctx, slot);
        if (d.event === 'slot_change_requested' && slot) await this.proposeSlot(tx, steps, d.id, slot, ctx);
        return null;
      case 'check_slot':
        if (slot) await this.proposeSlot(tx, steps, d.id, slot, ctx);
        return null;
      case 'appointment_event':
        await this.engine.appointment(tx, steps, d.id, d.event, 'customer');
        return null;
      case 'handoff':
        await this.engine.conversationControl(tx, steps, ctx.conversationId, 'bot_escalated', 'system', undefined, undefined, HANDOFF_REASON[d.reason]);
        return null;
      case 'ask':
      case 'reply':
      case 'external':
      case 'proof':
        return null;
    }
  }

  /** The slot a waitlist request names: an exact time in the words, else the taken one the customer had asked for. */
  private wantedStart(slotText: string | null, question: BotQuestion | null, now: Date): string | null {
    const words = slotText ? readSlotWords(slotText, now) : null;
    if (words?.kind === 'exact') return words.start.toISOString();
    return question?.wanted ?? null;
  }

  /** The customer's project that waits for its next session, with an active artist and nothing booked ahead (R4). */
  private openProject(customerId: string, now: Date) {
    return this.prisma.project.findFirst({
      where: {
        customerId,
        stage: { in: [...AWAITING_SESSION] },
        primaryStaff: { active: true },
        appointments: { none: { status: { in: [...LIVE] }, startTime: { gte: now } } },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
  }

  /** R50: the customer's last request, when it was abandoned within RESUME_DAYS and had choices worth keeping. */
  private async abandoned(customerId: string, now: Date): Promise<{ id: string } | null> {
    const last = await this.prisma.bookingRequest.findFirst({ where: { customerId }, orderBy: { createdAt: 'desc' } });
    if (!last || last.state !== 'abandoned' || now.getTime() - last.updatedAt.getTime() > RESUME_DAYS * 86_400_000) return null;
    const details = bookingRequestDetailsSchema.parse(last.details ?? {});
    return last.kind || last.staffId || details.description ? { id: last.id } : null;
  }

  /** R50: the earlier choices come back. A request whose artist and length were settled goes straight to the slot. */
  private async resume(tx: Tx, steps: EngineStep[], fromId: string, ctx: Ctx): Promise<string | null> {
    const from = await tx.bookingRequest.findUnique({ where: { id: fromId } });
    if (!from) return null;
    const kind = from.kind === 'consultation' || from.kind === 'session' ? from.kind : null;
    if (kind && (from.staffId || from.anyArtist) && (kind === 'consultation' || from.estimate !== null)) {
      const request = await this.requests.resume(tx, from, { customerId: ctx.customerId, conversationId: ctx.conversationId });
      steps.push({ entity: 'booking_requests', id: request.id, event: 'resumed', from: 'choosing_slot', to: 'choosing_slot', effects: ['ask_slot'] });
      return request.id;
    }
    const details = bookingRequestDetailsSchema.parse(from.details ?? {});
    const request = await this.engine.startRequest(tx, steps, { customerId: ctx.customerId, conversationId: ctx.conversationId, details });
    if (kind) await this.requestEvent(tx, steps, request.id, 'kind_chosen', { kind }, ctx);
    if (from.staffId) await this.requestEvent(tx, steps, request.id, 'artist_chosen', { artistId: from.staffId }, ctx);
    return request.id;
  }

  /** R4: the artist, the quote and the length of the last session are known, so the request starts at the slot. */
  private async startNextSession(tx: Tx, steps: EngineStep[], projectId: string, ctx: Ctx): Promise<string | null> {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      include: {
        appointments: {
          where: { kind: 'session', durationMinutes: { not: null }, status: { notIn: ['cancelled', 'no_show'] } },
          orderBy: { startTime: 'desc' },
          take: 1,
          select: { durationMinutes: true },
        },
      },
    });
    if (!project?.primaryStaffId) return null;
    const minutes = project.appointments[0]?.durationMinutes ?? null;
    const request = await this.requests.startNextSession(tx, {
      customerId: ctx.customerId,
      conversationId: ctx.conversationId,
      projectId,
      staffId: project.primaryStaffId,
      estimate: minutes
        ? { priceMin: project.quoteMin ?? 0, priceMax: Math.max(project.quoteMax ?? 0, project.quoteMin ?? 0), durationMinutes: minutes, sessions: project.estimatedSessions ?? 1 }
        : null,
    });
    steps.push({ entity: 'booking_requests', id: request.id, event: 'next_session', from: 'choosing_slot', to: 'choosing_slot', effects: ['ask_slot'] });
    return request.id;
  }

  /** D1: the deposit takes the file as a proof, and the ledger keeps each file as a payment waiting for staff. */
  private async proof(tx: Tx, steps: EngineStep[], appointmentId: string, deposit: { id: string; amount: number }, mediaIds: string[], now: Date) {
    const r = await this.engine.deposit(tx, steps, deposit.id, 'proof_submitted', 'customer');
    if (!r.ok) return;
    const { projectId } = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, select: { projectId: true } });
    for (const id of mediaIds)
      await this.ledger.recordProof(tx, { projectId, appointmentId, depositId: deposit.id, amount: deposit.amount, receiptUrl: `/v1/messages/${id}/media`, now });
  }

  /** The storage keys of the files, or the message id while a file is still being downloaded. */
  private async mediaKeys(tx: Tx, ids: string[]): Promise<string[]> {
    const rows = await tx.message.findMany({ where: { id: { in: ids } }, select: { id: true, mediaKey: true } });
    return ids.map((id) => rows.find((r) => r.id === id)?.mediaKey ?? `message:${id}`);
  }

  private async proposeSlot(tx: Tx, steps: EngineStep[], id: string, slot: CheckedSlot, ctx: Ctx) {
    ctx.slot = slot.check;
    if (slot.check.check !== 'ok') ctx.offered = slot.check.alternatives;
    await this.requestEvent(tx, steps, id, 'slot_proposed', {}, ctx, slot);
  }

  private async requestEvent(
    tx: Tx,
    steps: EngineStep[],
    id: string,
    event: Parameters<BookingEngineService['bookingRequest']>[3],
    data: RequestData,
    ctx: Ctx,
    slot: CheckedSlot | null = null,
  ) {
    const row = await tx.bookingRequest.findUniqueOrThrow({ where: { id } });
    const details = mergeDetails(row.details, data.details);
    // An answer with no new details: asked once more, then a consultation is suggested (R14).
    const nothingNew = event === 'details_given' && !data.details && !data.bigPiece;
    const kind = data.kind ?? (row.kind === 'consultation' || row.kind === 'session' ? row.kind : null);
    if (event === 'slot_confirmed') {
      ctx.slot = slot?.check ?? null;
      // R40: taken meanwhile: the nearest free slots are offered with the apology.
      if (slot && slot.check.check !== 'ok') ctx.offered = slot.check.alternatives;
    }
    const facts = requestFacts({
      kind,
      details,
      bigPiece: isBigPiece(details, data.bigPiece ?? false),
      activeArtists: ctx.artists.length,
      slotCheck: slot?.check.check,
      staffApproval: ctx.staffApproval,
      artistAway: event === 'artist_chosen' && data.artistId ? (await this.slots.awayUntil(data.artistId, ctx.now)) !== null : false,
    });
    const write = {
      ...(data.kind ? { kind: data.kind } : {}),
      ...(data.artistId ? { staffId: data.artistId, anyArtist: false } : {}),
      ...(data.anyArtist ? { staffId: null, anyArtist: true } : {}),
      ...(event === 'slot_proposed' && slot?.check.check === 'ok' && slot.staffId ? { staffId: slot.staffId } : {}),
      ...(data.details || nothingNew ? { details: nothingNew ? { ...details, followUpAsked: true } : details } : {}),
      ...(event === 'slot_proposed' && slot?.check.check === 'ok' ? { proposedStart: slot.start } : {}),
      // With one artist the artist step is skipped, so the request takes that artist now.
      ...(event === 'kind_chosen' && ctx.artists.length === 1 ? { staffId: ctx.artists[0]!.id } : {}),
      lastCustomerAt: ctx.now,
    };
    return this.engine.bookingRequest(tx, steps, id, event, facts, 'customer', write);
  }
}
