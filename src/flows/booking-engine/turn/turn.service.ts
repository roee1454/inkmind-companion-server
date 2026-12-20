import { Injectable } from '@nestjs/common';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { type BotQuestion, quickAnswer, readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { DepositLedgerService } from '../../../domain/payments/deposit-ledger.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { isWaitlistNotice, SlotTakenMeanwhileError, TIMER_FACTS, TurnSupersededError, type EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { interpreterContext } from '../interpret/context.rules.js';
import { type ChatLine, type Interpretation, NOT_UNDERSTOOD } from '../interpret/interpretation.rules.js';
import { InterpreterService } from '../interpret/interpreter.service.js';
import { type SlotCheck, SlotService } from '../slots/slot.service.js';
import { AvailabilityProbe } from '../slots/probe.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { WaitlistTurns } from '../waitlist/turns.service.js';
import { TurnFiles } from './turn-files.service.js';
import { ParticipantRequests } from './participants.service.js';
import { questionAfter } from './question.rules.js';
import { TurnReads } from './reads.service.js';
import { isBigPiece, mergeDetails, requestFacts, slotSaid, wantedHours, wantedStart } from './request.rules.js';
import { type CheckedSlot, SlotPick, type SlotCtx } from './slot-pick.service.js';
import { decideTurn, HANDOFF_DETAILS, HANDOFF_REASON, pickFocus, type RequestData, type TurnDecision, type TurnResult } from './turn.rules.js';
import { artistInText, languageOf } from './words.rules.js';

const LIVE = ['pending', 'confirmed'] as const;
export type { TurnResult } from './turn.rules.js';

/** Waitlist offers and endings are told to their own customer after commit (OffersService), never in this turn's reply (B-02). */
const ownSteps = (steps: EngineStep[]) => steps.filter((s) => !isWaitlistNotice(s));

interface Ctx extends SlotCtx {
  conversationId: string;
  /** The held or confirmed appointment the turn is about, and the open request, for joining the waitlist. */
  appointmentId: string | null;
  openRequestId: string | null;
  artists: { id: string; name: string; portfolioUrl: string | null }[];
  staffApproval: boolean;
  /** Filled while executing: the slot check. */
  slot: SlotCheck | null;
  /** B-70: the hours the customer said they wait for ("בערב"), the waitlist window. */
  waitHours?: { from: number; to: number };
  /** Pictures and files that came with this turn. */
  media: number;
}

/**
 * One customer turn in the new engine: read the message (without the model when it is a bare answer to
 * the open question), decide one action, run it through the machines, store the next question and log it.
 */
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
    private readonly reads: TurnReads,
    private readonly pick: SlotPick,
    private readonly participants: ParticipantRequests,
    private readonly turnFiles: TurnFiles,
    private readonly probe: AvailabilityProbe,
  ) {}

  async handle(input: {
    conversationId: string;
    messageId: string | null;
    text: string;
    /** The conversation before the new message, oldest first: what the interpreter reads the message against. */
    history?: readonly ChatLine[];
    now?: Date;
    /** When the customer wrote: day words are read from it, though the turn may run later (B-18). */
    saidAt?: Date;
    /** Files (photos, documents) the customer sent with this turn, by message id. */
    mediaIds?: string[];
    superseded?: () => Promise<boolean>;
  }): Promise<TurnResult> {
    const mediaIds = input.mediaIds ?? [];
    const now = input.now ?? new Date();
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: input.conversationId },
      select: { id: true, customerId: true, botQuestion: true, customer: { select: { name: true } } },
    });
    const [openRequest, appointmentRows, allArtists, settings, lastTurn, faqs] = await Promise.all([
      this.requests.openFor(conversation.customerId),
      this.prisma.appointment.findMany({
        where: { customerId: conversation.customerId, status: { in: [...LIVE] }, startTime: { gte: now } },
        orderBy: { startTime: 'asc' },
        select: { id: true, status: true, cancelledBy: true, startTime: true, kind: true, staffId: true },
      }),
      this.prisma.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } }),
      this.settings.get(),
      this.prisma.botTurn.findFirst({ where: { conversationId: input.conversationId }, orderBy: { createdAt: 'desc' }, select: { decision: true, interpretation: true } }),
      this.prisma.faq.findMany({ orderBy: { createdAt: 'asc' }, select: { question: true, answer: true } }),
    ]);
    // B-22: an artist who turned the open request down is not offered for it again.
    const declined = new Set(bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).declinedArtists ?? []);
    const artists = allArtists.filter((a) => !declined.has(a.id));
    const appointments = appointmentRows.map((a) => ({ id: a.id, state: appointmentMachineState(a), start: a.startTime }));
    const focus = pickFocus({ openRequest: openRequest && { id: openRequest.id, state: openRequest.state }, appointments });
    const stored = readBotQuestion(conversation.botQuestion);
    // A question about a request that is no longer the open one (closed, or reset by staff) is not answered against.
    const stale = stored?.target?.entity === 'booking_request' && stored.kind !== 'resume_request' && stored.target.id !== openRequest?.id;
    let [question, wantedFree] = [stale ? null : stored, false];
    // The times on offer were free when offered; the calendar may have changed since (a taken slot freed, a block removed).
    if (question?.kind === 'choose_slot') {
      const fresh = await this.pick.refreshOffer(question, openRequest?.id ?? null, { artists, customerId: conversation.customerId, now });
      question = { ...question, options: fresh.options };
      wantedFree = fresh.wantedFree;
    }
    // B-68: a payment photo while a request is also open still belongs to the held appointment's deposit.
    const depositOf = focus?.entity === 'appointment' ? focus.id : appointments.find((a) => a.state === 'held')?.id;
    const deposit = depositOf
      ? await this.prisma.deposit.findUnique({ where: { appointmentId: depositOf }, select: { id: true, state: true, amount: true, appointmentId: true } })
      : null;
    const [textless, quick] = [!input.text.trim(), quickAnswer(question, input.text)] as const;
    const formPending = focus?.entity === 'appointment' && (await this.prisma.healthForm.count({ where: { appointmentId: focus.id, state: 'sent' } })) > 0;
    const waitlist = await this.waitlists.activeFor(conversation.customerId);
    const nameOf = (id: string | null) => allArtists.find((a) => a.id === id)?.name ?? null;
    const reading: Interpretation | null = quick || textless
      ? null
      : await this.interpreter.interpret(
          input.text,
          interpreterContext({
            now,
            question,
            focus,
            request: openRequest && {
              state: openRequest.state,
              participant: openRequest.participant,
              kind: openRequest.kind,
              artistName: nameOf(openRequest.staffId),
              anyArtist: openRequest.anyArtist,
              details: bookingRequestDetailsSchema.parse(openRequest.details ?? {}),
              proposedStart: openRequest.proposedStart,
              estimate: openRequest.estimate === null ? null : bookingEstimateSchema.parse(openRequest.estimate),
            },
            appointments: appointmentRows.map((a) => ({ start: a.startTime, state: appointmentMachineState(a), kind: a.kind, artistName: nameOf(a.staffId) })),
            status: { deposit, formPending, waitlist: waitlist && { status: waitlist.status, wantedStart: waitlist.wantedStart } },
            artists: artists.map((a) => a.name),
            faqs: faqs.map((f) => f.question),
            history: input.history ?? [],
            attachments: mediaIds.length,
          }),
        );
    const wanted = reading?.intent === 'waitlist' ? wantedStart(reading.slotText, question?.wanted ?? null, openRequest?.proposedStart ?? null, now) : null;
    const lastDecision = lastTurn?.decision as { do?: string; reply?: string } | null;
    const decided = decideTurn({
      focus,
      appointments,
      question,
      quick,
      // A bare answer is read against the open question first; the reading is not looked at.
      reading: reading ?? NOT_UNDERSTOOD,
      // B-81: the last turn was unclear whether it was asked again or the reading was empty and low.
      unclearStreak: (lastDecision?.do === 'reply' && lastDecision.reply === 'ask_again') || (lastTurn?.interpretation as { confidence?: string } | null)?.confidence === 'low' ? 1 : 0,
      artists,
      media: mediaIds.length,
      inspiredFollowUp: bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).followUpAsked && bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).references.length + mediaIds.length > 0,
      textless,
      deposit,
      formPending,
      openProject: focus ? null : await this.reads.openProject(conversation.customerId, now),
      abandoned: focus ? null : await this.reads.abandoned(conversation.customerId, now),
      studioCancelled: focus?.entity === 'booking_request' && (await this.reads.studioCancelledLately(conversation.customerId, now)),
      waitlist: waitlist && { id: waitlist.id },
      wanted,
      replaces: openRequest?.replacesAppointmentId ?? null,
      foreign: languageOf(input.text) === 'other',
      textArtist: artistInText(artists, input.text),
      participants: await this.reads.openParticipants(conversation.customerId),
    });
    // The time they asked for first is free now and this message moved nothing: it is offered again, checked, instead of the old list.
    const decision: TurnDecision =
      wantedFree && decided.do === 'reply' && openRequest && question?.wanted ? { do: 'check_slot', id: openRequest.id, text: null, start: question.wanted } : decided;

    const ctx: Ctx = {
      conversationId: input.conversationId,
      customerId: conversation.customerId,
      appointmentId: focus?.entity === 'appointment' ? focus.id : null,
      openRequestId: openRequest?.id ?? null,
      media: mediaIds.length,
      artists,
      staffApproval: settings.staffApprovalBeforeHold,
      now,
      saidAt: input.saidAt ?? now,
      question,
      offered: [],
      slot: null,
      slotNote: null,
      ...(wanted && reading ? { waitHours: wantedHours(reading.slotText, new Date(wanted), now) } : {}),
    };
    // The slot is checked before the transaction: the calendar reads go through their own client.
    let preSlot = await this.pick.beforeRun(decision, openRequest?.id ?? null, ctx);
    if (input.superseded && (await input.superseded())) throw new TurnSupersededError();

    const work = (preSlot: CheckedSlot | null) => async (tx: Tx, steps: EngineStep[]) => {
      if (decision.do === 'proof' && deposit) await this.proof(tx, steps, deposit, mediaIds, now);
      const requestId = await this.execute(tx, steps, decision, ctx, preSlot);
      if (decision.do !== 'proof') await this.turnFiles.keepAsReferences(tx, { opened: requestId, referenced: requestId ?? openRequest?.id, customerId: conversation.customerId, conversationId: input.conversationId, now, mediaIds });
      const next = questionAfter(decision, ownSteps(steps), {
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
    };
    const first = await this.engine.run(work(preSlot)).catch(async (error: unknown) => {
      if (!(error instanceof SlotTakenMeanwhileError)) throw error;
      // B-14: another customer's hold won the slot: checked again, it is now taken and alternatives are offered.
      ctx.offered = [];
      ctx.slot = null;
      preSlot = await this.pick.beforeRun(decision, openRequest?.id ?? null, ctx);
      return this.engine.run(work(preSlot));
    });
    const later = await this.savedSlot(decision, first.steps, ctx, question);
    const steps = ownSteps([...first.steps, ...(later?.steps ?? [])]);
    const result = { ...first.result, next: later ? later.next : first.result.next };
    // B-28: the request of this turn went to staff, and someone else's waits its turn: the bot moves on to it.
    const movedOn = await this.participants.moveOn({ conversationId: input.conversationId, customerId: conversation.customerId, question: result.next, artists, now });
    if (movedOn) result.next = movedOn.question;
    const asked = [reading?.faq, ...(reading?.otherFaqs ?? [])].filter((n): n is number => typeof n === 'number');
    const answers = [...new Set(asked)].map((n) => faqs[n - 1]?.answer).filter((a): a is string => Boolean(a));
    const faqAnswer = answers.length ? answers.join('\n\n') : null;
    const askedBefore = later ? { askedBefore: `הלקוח ביקש קודם: "${later.said}"` } : {};
    const probe = await this.probe.after({ customerId: conversation.customerId, reading, decision, slotWork: Boolean(ctx.slot || ctx.slotNote || ctx.offered.length || later), artists, now, saidAt: ctx.saidAt });
    return { turnId: result.turnId, decision, steps, slot: ctx.slot, question: result.next, faqAnswer, reading, slotNote: ctx.slotNote, ...(movedOn ? { movedOnTo: movedOn.participant } : {}), ...askedBefore, probe };
  }

  /**
   * Spec 01 §1, never ask twice: a day or hour the customer said before the request asked for a slot is
   * checked as soon as it does, in the same turn, as if they had said it now.
   */
  private async savedSlot(decision: TurnDecision, steps: EngineStep[], ctx: Ctx, previous: BotQuestion | null) {
    if (decision.do === 'check_slot' || (decision.do === 'request_event' && decision.event === 'slot_change_requested')) return null;
    const asking = steps.find((s) => s.entity === 'booking_requests' && s.effects.includes('ask_slot'));
    if (!asking) return null;
    const row = await this.prisma.bookingRequest.findUnique({ where: { id: asking.id }, select: { details: true } });
    const { slotText: text, slotSaidAt } = bookingRequestDetailsSchema.parse(row?.details ?? {});
    if (!text) return null;
    const again: TurnDecision = { do: 'check_slot', id: asking.id, text, start: null };
    // B3: "שלישי הקרוב" is the Tuesday after the day it was said, not after today.
    const [turnSaidAt, saidAt] = [ctx.saidAt, slotSaidAt ? new Date(slotSaidAt) : ctx.saidAt];
    const slot = await this.pick.beforeRun(again, asking.id, Object.assign(ctx, { saidAt })).finally(() => (ctx.saidAt = turnSaidAt));
    // Not understood: the request just asks for a slot, as it would have. A full day keeps its note with the nearest days.
    if (!slot && !ctx.offered.length) return (ctx.slotNote = null);
    const { result, steps: more } = await this.engine.run(async (tx, more) => {
      await this.execute(tx, more, again, ctx, slot);
      const next = questionAfter(again, ownSteps(more), {
        requestId: asking.id,
        artists: ctx.artists,
        offeredSlots: ctx.offered,
        targets: [],
        askedAt: ctx.now.toISOString(),
        previous,
        wanted: ctx.slot?.check === 'taken' ? (slot?.start ?? null) : null,
      });
      await this.questions.set(tx, ctx.conversationId, next);
      return next;
    });
    return { steps: more, next: result, said: text };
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
        const said = { ...d.data.details, ...slotSaid(d.data.slotText, ctx.saidAt), ...(d.data.bigPiece ? { bigPiece: true } : {}) };
        const request = await this.engine.startRequest(tx, steps, {
          customerId: ctx.customerId,
          conversationId: ctx.conversationId,
          ...(d.participant ? { participant: d.participant } : {}),
          ...(Object.keys(said).length ? { details: mergeDetails(null, said) } : {}),
          // B-10: an artist named before the kind is kept on the request and taken once the kind is chosen.
          ...(d.data.artistId ? { staffId: d.data.artistId } : d.data.anyArtist ? { anyArtist: true } : {}),
        });
        if (d.data.kind) await this.kindChosen(tx, steps, request.id, d.data, ctx);
        if (d.alsoFor) await this.participants.queue(tx, { customerId: ctx.customerId, conversationId: ctx.conversationId, participant: d.alsoFor, data: d.data });
        return request.id;
      }
      case 'add_participant':
        await this.participants.queue(tx, { customerId: ctx.customerId, conversationId: ctx.conversationId, participant: d.participant, data: d.data });
        return null;
      case 'start_next_session':
        return this.startNextSession(tx, steps, d.projectId, ctx);
      case 'resume_request':
        return this.resume(tx, steps, d.fromId, ctx);
      case 'join_waitlist':
        await this.waitlistTurns.join(tx, steps, { customerId: ctx.customerId, start: new Date(d.start), appointmentId: ctx.appointmentId, openRequestId: ctx.openRequestId, now: ctx.now, hours: ctx.waitHours });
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
        if (d.event === 'kind_chosen') await this.kindChosen(tx, steps, d.id, d.data, ctx);
        else if (d.event === 'other_artist_requested') await this.otherArtist(tx, steps, d.id, d.data, ctx);
        else {
          const r = await this.requestEvent(tx, steps, d.id, d.event, d.data, ctx, slot);
          if (r.ok && (d.event === 'details_given' || d.event === 'consultation_accepted')) await this.takeKnownArtist(tx, steps, d.id, ctx);
        }
        if (d.event === 'slot_change_requested' && slot) await this.proposeSlot(tx, steps, d.id, slot, ctx);
        return null;
      case 'check_slot':
        if (slot) await this.proposeSlot(tx, steps, d.id, slot, ctx);
        return null;
      case 'appointment_event': {
        const r = await this.engine.appointment(tx, steps, d.id, d.event, 'customer');
        // B3: the appointment being moved is cancelled, so the move request closes with it.
        if (d.event === 'cancel_confirmed' && r.ok && r.to === 'cancelled_by_customer' && ctx.openRequestId) {
          const open = await tx.bookingRequest.findUnique({ where: { id: ctx.openRequestId }, select: { replacesAppointmentId: true } });
          if (open?.replacesAppointmentId === d.id) await this.engine.bookingRequest(tx, steps, ctx.openRequestId, 'cancelled', TIMER_FACTS, 'customer');
        }
        return null;
      }
      case 'handoff':
        await this.engine.conversationControl(tx, steps, ctx.conversationId, 'bot_escalated', 'system', undefined, undefined, HANDOFF_REASON[d.reason], HANDOFF_DETAILS[d.reason]);
        return null;
      case 'ask':
      case 'reply':
      case 'external':
      case 'proof':
        return null;
    }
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
    // B-78: "any artist" comes back too.
    if (kind) {
      const artist = from.staffId ? { artistId: from.staffId } : from.anyArtist ? { anyArtist: true } : {};
      await this.requestEvent(tx, steps, request.id, 'kind_chosen', { kind, ...artist }, ctx);
      await this.takeKnownArtist(tx, steps, request.id, ctx);
    }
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

  /**
   * D1: the deposit takes the files as a proof, and the ledger keeps one payment waiting for staff. Several
   * screenshots of one transfer are one payment, never the deposit counted twice (B-04); a deposit that already has
   * a proof waiting gets no second payment.
   */
  private async proof(tx: Tx, steps: EngineStep[], deposit: { id: string; amount: number; appointmentId: string }, mediaIds: string[], now: Date) {
    const r = await this.engine.deposit(tx, steps, deposit.id, 'proof_submitted', 'customer');
    if (!r.ok) return;
    if ((await tx.payment.count({ where: { depositId: deposit.id, status: 'pending_verification' } })) > 0) return;
    const { projectId } = await tx.appointment.findUniqueOrThrow({ where: { id: deposit.appointmentId }, select: { projectId: true } });
    await this.ledger.recordProof(tx, { projectId, appointmentId: deposit.appointmentId, depositId: deposit.id, amount: deposit.amount, receiptUrl: mediaIds[0] ? `/v1/messages/${mediaIds[0]}/media` : null, now });
    await this.turnFiles.fileAsReceipts(tx, deposit.appointmentId, mediaIds);
  }

  /** The kind, then an artist the customer already named (R12 is not asked again). */
  private async kindChosen(tx: Tx, steps: EngineStep[], id: string, data: RequestData, ctx: Ctx) {
    const { artistId: named, anyArtist: anyNamed, ...rest } = data;
    // B-10: an artist the request already has (named before the kind) is not asked for again.
    const had = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { staffId: true, anyArtist: true } });
    const artistId = named ?? had.staffId ?? undefined;
    const anyArtist = anyNamed ?? (had.anyArtist || undefined);
    // BC-083: the artist is kept on the request now, and taken once the details are in and the artist list is due.
    const r = await this.requestEvent(tx, steps, id, 'kind_chosen', { ...rest, ...(artistId ? { artistId } : anyArtist ? { anyArtist: true } : {}) }, ctx);
    if (r.ok) await this.takeKnownArtist(tx, steps, id, ctx);
  }

  /** The request reached the artist list with an artist it already has (named early, or kept): the list is not asked. */
  private async takeKnownArtist(tx: Tx, steps: EngineStep[], id: string, ctx: Ctx) {
    const row = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { state: true, staffId: true, anyArtist: true } });
    if (row.state !== 'choosing_artist' || !(row.staffId || row.anyArtist)) return;
    await this.requestEvent(tx, steps, id, 'artist_chosen', row.staffId ? { artistId: row.staffId } : { anyArtist: true }, ctx);
  }

  /** B-26: "רוצה דווקא אצל מאיה" mid-way: the artist changes and the named one is taken in the same turn. */
  private async otherArtist(tx: Tx, steps: EngineStep[], id: string, data: RequestData, ctx: Ctx) {
    const { artistId, anyArtist, ...rest } = data;
    const r = await this.requestEvent(tx, steps, id, 'other_artist_requested', rest, ctx);
    if (!r.ok || !(artistId || anyArtist)) return;
    const state = (await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { state: true } })).state;
    if (state === 'choosing_artist') await this.requestEvent(tx, steps, id, 'artist_chosen', artistId ? { artistId } : { anyArtist: true }, ctx);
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
    const merged = mergeDetails(
      row.details,
      { ...data.details, ...slotSaid(data.slotText, ctx.saidAt), ...(data.bigPiece ? { bigPiece: true } : {}), ...(data.insistEstimate ? { insistEstimate: true } : {}) },
      { append: event === 'details_added' },
    );
    // A proposed slot answers what was said earlier: it is not checked again.
    const { slotText: _used, slotSaidAt: _when, ...withoutSlot } = merged;
    const details = event === 'slot_proposed' ? withoutSlot : merged;
    const detailsChanged = Boolean(data.details || data.slotText || data.bigPiece) || (event === 'slot_proposed' && _used !== undefined);
    // An answer with no new details: asked once more, then a consultation is suggested (R14).
    const nothingNew = event === 'details_given' && !data.details && !data.bigPiece;
    const hasReferences = details.references.length + ctx.media > 0;
    const kind = data.kind ?? (row.kind === 'consultation' || row.kind === 'session' ? row.kind : null);
    if (event === 'slot_confirmed') {
      ctx.slot = slot?.check ?? null;
      // R40: taken meanwhile: the nearest free slots are offered with the apology.
      if (slot && slot.check.check !== 'ok') ctx.offered = slot.check.alternatives;
    }
    // B-95: a slot staff proposed themselves needs no second approval once the customer says yes.
    const byStaff = event === 'slot_confirmed' && (await this.reads.lastRequestEvent(tx, id)) === 'staff_proposed_slot';
    const facts = requestFacts({
      kind,
      details,
      bigPiece: isBigPiece(details, data.bigPiece ?? false),
      slotCheck: slot?.check.check,
      staffApproval: ctx.staffApproval && !byStaff,
      pendingReferences: ctx.media,
      artistAway: event === 'artist_chosen' && data.artistId ? (await this.slots.awayUntil(data.artistId, ctx.now)) !== null : false,
    });
    const askedNow = event === 'details_given' && hasReferences && !details.followUpAsked && !facts.detailsComplete && !facts.bigPiece;
    const write = {
      ...(data.kind ? { kind: data.kind } : {}),
      ...(data.artistId ? { staffId: data.artistId, anyArtist: false } : {}),
      ...(data.anyArtist ? { staffId: null, anyArtist: true } : {}),
      ...(event === 'slot_proposed' && slot?.check.check === 'ok' && slot.staffId ? { staffId: slot.staffId } : {}),
      // With pictures the one question is asked at the first answer that is not enough, whatever it said; after it the artist estimates.
      ...(detailsChanged || nothingNew || askedNow ? { details: nothingNew || askedNow ? { ...details, followUpAsked: true } : details } : {}),
      ...(event === 'slot_proposed' && slot?.check.check === 'ok' ? { proposedStart: slot.start } : {}),
      lastCustomerAt: ctx.now,
    };
    return this.engine.bookingRequest(tx, steps, id, event, facts, 'customer', write);
  }
}
