import { slotWordsLabel } from '../slots/slot.rules.js';
import { faqLocationSchema } from '../../../domain/faq/faq.dto.js';
import { Injectable } from '@nestjs/common';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { bookingRequestDetailsSchema, slotMinutes } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { type BotQuestion, quickAnswer, readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { isWaitlistNotice, SlotTakenMeanwhileError, TIMER_FACTS, TurnSupersededError, type EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { requestSummary } from '../interpret/context.rules.js';
import { type ChatLine, lastSpeaker, NOT_UNDERSTOOD } from '../interpret/interpretation.rules.js';
import { TurnReader } from '../interpret/reader.service.js';
import { type SlotCheck, SlotService } from '../slots/slot.service.js';
import { BookedChange } from './booked/change.service.js';
import { NextSession } from './booked/next-session.service.js';
import { AvailabilityProbe } from '../slots/probe.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { WaitlistTurns } from '../waitlist/turns.service.js';
import { TurnFiles } from './turn-files.service.js';
import { ParticipantRequests } from './participants.service.js';
import { questionAfter } from './question.rules.js';
import { TurnReads } from './reads.service.js';
import { caughtAnything } from '../interpret/catch-up.rules.js';
import { isBigPiece, mergeDetails, requestFacts, slotSaid, wantedHours, wantedStart, withoutConfirmation } from './request.rules.js';
import { type CheckedSlot, SlotPick, type SlotCtx } from './slot-pick.service.js';
import type { RequestData, TurnDecision, TurnInput, TurnResult } from './decision/decision.rules.js';
import { decidePickUp } from './decision/pick-up.rules.js';
import { decideTurn, pickFocus } from './turn.rules.js';
import { HANDOFF_DETAILS, HANDOFF_REASON, MOST_ASK_AGAIN, unclearStreak } from './handoff.rules.js';
import { artistInText, type Language, languageOf } from './words.rules.js';

const LIVE = ['pending', 'confirmed'] as const;
export type { TurnResult } from './decision/decision.rules.js';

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
  mediaIds: string[];
  /** BC-084: the customer said yes to the time staff offered: taken without the bot's own approval step. */
  staffOffered?: boolean;
  /** BC-180: that yes came before the request asked for a time. */
  agreedSlot?: boolean;
}

interface TurnMessage {
  conversationId: string;
  messageId: string | null;
  text: string;
  /** The conversation before the new message, oldest first: what the interpreter reads the message against. */
  history?: readonly ChatLine[];
  now?: Date;
  /** When the customer wrote: day words are read from it, though the turn may run later (B-18). */
  saidAt?: Date;
  /** The conversation's language; Hebrew unless the caller says. */
  language?: Language;
  /** Files (photos, documents) the customer sent with this turn, by message id. */
  mediaIds?: string[];
  superseded?: () => Promise<boolean>;
  /** BC-084: the conversation since the bot's last turn, when staff wrote in it: read for what was settled meanwhile. */
  sinceStaff?: readonly ChatLine[];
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
    private readonly reader: TurnReader,
    private readonly slots: SlotService,
    private readonly requests: BookingRequestsService,
    private readonly questions: BotQuestionService,
    private readonly log: BotTurnLogService,
    private readonly settings: SettingsService,
    private readonly waitlists: WaitlistService,
    private readonly waitlistTurns: WaitlistTurns,
    private readonly reads: TurnReads,
    private readonly pick: SlotPick,
    private readonly participants: ParticipantRequests,
    private readonly turnFiles: TurnFiles,
    private readonly probe: AvailabilityProbe,
    private readonly nextSession: NextSession,
    private readonly bookedChange: BookedChange,
  ) {}

  async handle(input: TurnMessage): Promise<TurnResult> {
    return (await this.turn(input, false))!;
  }

  /** BC-180: given back by staff with no new message from the customer; null when nothing they settled moves the booking. */
  pickUp(input: TurnMessage): Promise<TurnResult | null> {
    return this.turn(input, true);
  }

  /** BC-189: the reply that asked for the missing details was never sent, so the one question about them is still to be asked. */
  unsaid(tx: Tx, requestId: string): Promise<void> {
    return this.requests.followUpUnsaid(tx, requestId);
  }

  private async turn(input: TurnMessage, pickUp: boolean): Promise<TurnResult | null> {
    const mediaIds = input.mediaIds ?? [];
    const now = input.now ?? new Date();
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: input.conversationId },
      select: { id: true, customerId: true, botQuestion: true, customer: { select: { name: true } } },
    });
    const [openRequest, appointmentRows, allArtists, settings, lastTurns, faqs] = await Promise.all([
      this.requests.openFor(conversation.customerId),
      this.prisma.appointment.findMany({
        where: { customerId: conversation.customerId, status: { in: [...LIVE] }, startTime: { gte: now } },
        orderBy: { startTime: 'asc' },
        select: { id: true, status: true, cancelledBy: true, startTime: true, kind: true, staffId: true, participant: true },
      }),
      this.prisma.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } }),
      this.settings.get(),
      this.prisma.botTurn.findMany({ where: { conversationId: input.conversationId, OR: [{ outcome: null }, { outcome: { not: 'superseded' } }] }, orderBy: { createdAt: 'desc' }, take: MOST_ASK_AGAIN, select: { decision: true, interpretation: true } }),
      this.prisma.faq.findMany({ orderBy: { createdAt: 'asc' }, select: { question: true, answer: true, location: true } }),
    ]);
    // B-22: an artist who turned the open request down is not offered for it again.
    const declined = new Set(bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).declinedArtists ?? []);
    const artists = allArtists.filter((a) => !declined.has(a.id));
    const appointments = appointmentRows.map((a) => ({ id: a.id, state: appointmentMachineState(a), start: a.startTime, participant: a.participant }));
    const focus = pickFocus({ openRequest: openRequest && { id: openRequest.id, state: openRequest.state }, appointments });
    const stored = readBotQuestion(conversation.botQuestion);
    // A question about a request that is no longer the open one (closed, or reset by staff) is not answered against.
    const stale =
      (stored?.target?.entity === 'booking_request' && stored.kind !== 'resume_request' && stored.target.id !== openRequest?.id) ||
      (stored?.kind === 'artist_change' && !appointments.some((a) => a.id === stored.target?.id));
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
    // BC-084: after staff wrote, "כן" answers them, not the bot's stored question: the model reads it.
    const staffSpokeLast = lastSpeaker(input.history) === 'staff';
    const [textless, quick] = [!input.text.trim(), staffSpokeLast ? null : quickAnswer(question, input.text)] as const;
    const formPending = focus?.entity === 'appointment' && (await this.prisma.healthForm.count({ where: { appointmentId: focus.id, state: 'sent' } })) > 0;
    const waitlist = await this.waitlists.activeFor(conversation.customerId);
    const nameOf = (id: string | null) => allArtists.find((a) => a.id === id)?.name ?? null;
    const { reading, caught, agreedSlot } = await this.reader.read(
      input.text,
      {
        // Read as of when the customer wrote (B-18), which the bot may answer later.
        now: input.saidAt ?? now, language: input.language ?? 'he', studioContext: settings.botContext, question, focus,
        request: requestSummary(openRequest, nameOf(openRequest?.staffId ?? null)),
        appointments: appointmentRows.map((a) => ({ start: a.startTime, state: appointmentMachineState(a), kind: a.kind, artistName: nameOf(a.staffId), participant: a.participant })),
        status: { deposit, formPending, waitlist: waitlist && { status: waitlist.status, wantedStart: waitlist.wantedStart } },
        artists: artists.map((a) => a.name),
        faqs: faqs.map((f) => f.question),
        history: input.history ?? [],
        attachments: mediaIds.length,
      },
      {
        skip: Boolean(quick || textless),
        pickUp,
        ...(input.sinceStaff ? { sinceStaff: input.sinceStaff } : {}),
        dates: { artists, staffId: openRequest?.staffId ?? null, durationMinutes: slotMinutes(openRequest?.estimate), requestId: openRequest?.id, customerId: conversation.customerId },
      },
    );
    const wanted = reading?.intent === 'waitlist' ? wantedStart(reading.slotText, question?.wanted ?? null, openRequest?.proposedStart ?? null, now) : null;
    const read: TurnInput = {
      focus,
      appointments,
      question,
      quick,
      // A bare answer is read against the open question first; the reading is not looked at.
      reading: reading ?? NOT_UNDERSTOOD,
      unclearStreak: unclearStreak(lastTurns),
      artists,
      media: mediaIds.length,
      inspiredFollowUp: bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).followUpAsked && bookingRequestDetailsSchema.parse(openRequest?.details ?? {}).references.length + mediaIds.length > 0,
      textless,
      deposit,
      formPending,
      openProject: focus ? null : await this.reads.openProject(conversation.customerId, now),
      // Staff said what is booked (BC-180): an earlier request that was dropped is not offered instead.
      abandoned: focus || caught?.kind ? null : await this.reads.abandoned(conversation.customerId, now),
      studioCancelled: focus?.entity === 'booking_request' && (await this.reads.studioCancelledLately(conversation.customerId, now)),
      waitlist: waitlist && { id: waitlist.id },
      wanted,
      replaces: openRequest?.replacesAppointmentId ?? null,
      foreign: languageOf(input.text) === 'other',
      text: input.text.trim(),
      textArtist: artistInText(artists, input.text),
      openRequests: await this.reads.openRequests(conversation.customerId),
      staffSpokeLast,
      agreedSlot,
    };
    const decided = pickUp ? decidePickUp(read, caught, openRequest?.kind ?? null) : decideTurn(read);
    if (!decided) return null;
    // The time they asked for first is free now and this message moved nothing: it is offered again, checked, instead of the old list.
    const decision: TurnDecision =
      wantedFree && decided.do === 'reply' && openRequest && question?.wanted ? { do: 'check_slot', id: openRequest.id, text: null, start: question.wanted } : decided;

    const ctx: Ctx = {
      conversationId: input.conversationId,
      customerId: conversation.customerId,
      appointmentId: focus?.entity === 'appointment' ? focus.id : (appointments.find((a) => a.id === openRequest?.replacesAppointmentId)?.id ?? null),
      openRequestId: openRequest?.id ?? null,
      media: mediaIds.length,
      mediaIds,
      artists,
      staffApproval: settings.staffApprovalBeforeHold,
      now,
      question,
      offered: [],
      slot: null,
      slotNote: null,
      agreedSlot,
      ...(wanted && reading ? { waitHours: wantedHours(reading.slotText, new Date(wanted)) } : {}),
    };
    // The slot is checked before the transaction: the calendar reads go through their own client.
    let preSlot = await this.pick.beforeRun(decision, openRequest?.id ?? null, ctx);
    if (input.superseded && (await input.superseded())) throw new TurnSupersededError();

    const work = (preSlot: CheckedSlot | null) => async (tx: Tx, steps: EngineStep[]) => {
      if (decision.do === 'proof' && deposit) await this.turnFiles.takeProof(tx, steps, deposit, mediaIds, now);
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
    const pin = faqLocationSchema.nullable().parse(asked.map((n) => faqs[n - 1]?.location).find(Boolean) ?? null);
    const probe = await this.probe.after({ customerId: conversation.customerId, reading, decision, slotWork: Boolean(ctx.slot || ctx.slotNote || ctx.offered.length || later), artists, now });
    return { turnId: result.turnId, decision, steps, slot: ctx.slot, question: result.next, faqAnswer, pin, reading, slotNote: ctx.slotNote, ...(movedOn ? { movedOnTo: movedOn.participant } : {}),
      ...(later && !(decision.do === 'appointment_event' && decision.slotText) ? { askedBefore: `הלקוח ביקש קודם: "${slotWordsLabel(later.said)}"` } : {}), probe, ...(caught && caughtAnything(caught) ? { caughtUp: caught } : {}) };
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
    const { slotText: text } = bookingRequestDetailsSchema.parse(row?.details ?? {});
    if (!text) return null;
    const again: TurnDecision = { do: 'check_slot', id: asking.id, text, start: null, ...(ctx.agreedSlot ? { agreed: true } : {}) };
    const slot = await this.pick.beforeRun(again, asking.id, ctx);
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
        const said = { ...d.data.details, ...slotSaid(d.data.slotText), ...(d.data.bigPiece ? { bigPiece: true } : {}) };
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
        return this.nextSession.start(tx, steps, d.projectId, ctx);
      case 'change_details':
        await this.bookedChange.apply(tx, steps, { appointmentId: d.id, details: d.details, bigPiece: d.bigPiece, said: d.said, mediaIds: ctx.mediaIds });
        return null;
      case 'resume_request':
        return this.resume(tx, steps, d.fromId, ctx);
      case 'join_waitlist':
        await this.waitlistTurns.join(tx, steps, { customerId: ctx.customerId, start: new Date(d.start), appointmentId: ctx.appointmentId, openRequestId: ctx.openRequestId, artistId: d.artistId, now: ctx.now, hours: ctx.waitHours });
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
        else if ((await this.requestEvent(tx, steps, d.id, d.event, d.data, ctx, slot)).ok && ['details_given', 'consultation_accepted'].includes(d.event))
          await this.takeKnownArtist(tx, steps, d.id, ctx);
        if (d.event === 'slot_change_requested' && slot) await this.proposeSlot(tx, steps, d.id, slot, ctx, d.agreed);
        return null;
      case 'check_slot':
        if (slot) await this.proposeSlot(tx, steps, d.id, slot, ctx, d.agreed);
        return null;
      case 'appointment_event': {
        const r = await this.engine.appointment(tx, steps, d.id, d.event, 'customer');
        const move = d.slotText && steps.find((s) => s.entity === 'booking_requests' && s.event === 'reopened');
        if (move) await this.requests.keepSlotWords(tx, move.id, d.slotText!);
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
      case 'artist_change_ok':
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
    if (kind) await this.kindChosen(tx, steps, request.id, { kind, ...(from.staffId ? { artistId: from.staffId } : from.anyArtist ? { anyArtist: true } : {}) }, ctx);
    return request.id;
  }

  /** BC-083: the kind, and an artist named with it or before it is kept; it is taken once the artist list is due (R12 is not asked again). */
  private async kindChosen(tx: Tx, steps: EngineStep[], id: string, data: RequestData, ctx: Ctx) {
    if ((await this.requestEvent(tx, steps, id, 'kind_chosen', data, ctx)).ok) await this.takeKnownArtist(tx, steps, id, ctx);
  }

  /** The request is at the artist list with an artist already named or kept: the list is not asked, the artist is taken. */
  private async takeKnownArtist(tx: Tx, steps: EngineStep[], id: string, ctx: Ctx, named?: { artistId?: string; anyArtist?: boolean }) {
    const row = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { state: true, staffId: true, anyArtist: true } });
    const artist = named?.artistId ? { artistId: named.artistId } : named?.anyArtist ? { anyArtist: true } : named ? null : row.staffId ? { artistId: row.staffId } : row.anyArtist ? { anyArtist: true } : null;
    if (row.state === 'choosing_artist' && artist) await this.requestEvent(tx, steps, id, 'artist_chosen', artist, ctx);
  }

  /** B-26: "רוצה דווקא אצל מאיה" mid-way: the artist changes and the named one is taken in the same turn. */
  private async otherArtist(tx: Tx, steps: EngineStep[], id: string, data: RequestData, ctx: Ctx) {
    const { artistId, anyArtist, ...rest } = data;
    const r = await this.requestEvent(tx, steps, id, 'other_artist_requested', rest, ctx);
    if (r.ok) await this.takeKnownArtist(tx, steps, id, ctx, { artistId, anyArtist });
  }

  /** BC-084: `agreed`, a yes to the time staff offered, takes a free slot at once: no "just checking", no second approval. */
  private async proposeSlot(tx: Tx, steps: EngineStep[], id: string, slot: CheckedSlot, ctx: Ctx, agreed = false) {
    ctx.slot = slot.check;
    if (slot.check.check !== 'ok') ctx.offered = slot.check.alternatives;
    const r = await this.requestEvent(tx, steps, id, 'slot_proposed', {}, ctx, slot);
    if (!agreed || !r.ok || r.to !== 'confirming_slot') return;
    await this.requestEvent(tx, steps, id, 'slot_confirmed', {}, { ...ctx, staffOffered: true }, slot);
    steps.splice(0, steps.length, ...withoutConfirmation(steps, id));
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
      { ...data.details, ...slotSaid(data.slotText), ...(data.bigPiece ? { bigPiece: true } : {}), ...(data.insistEstimate ? { insistEstimate: true } : {}) },
      { append: event === 'details_added' },
    );
    // A proposed slot answers what was said earlier: it is not checked again.
    const { slotText: _used, ...withoutSlot } = merged;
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
    const byStaff = event === 'slot_confirmed' && (ctx.staffOffered || (await this.reads.lastRequestEvent(tx, id)) === 'staff_proposed_slot');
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
