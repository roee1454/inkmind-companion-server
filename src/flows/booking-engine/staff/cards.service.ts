import { Injectable } from '@nestjs/common';
import { bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller, type TellExtra } from '../reply/teller.service.js';
import { SlotPick } from '../turn/slot-pick.service.js';
import { requestFacts } from '../turn/request.rules.js';
import { CustomerBlacklist } from '../../../domain/customers/blacklist/blacklist.service.js';
import { buildQuestionAnswerList } from '../../../domain/customers/health/health-answers.rules.js';
import { ProjectQuote } from '../estimate/quote.service.js';
import { NewTimeOffers } from '../arrival/new-time.service.js';
import { CardFiles } from './card-files.service.js';
import { type CardAction, CARD_ACTIONS, type CardKind, rejectionText } from './cards.rules.js';
import type { BotCardDto, BotCardsDtoShape } from './cards.dto.js';

/** The question whether a customer came leaves the list after a day: an offer of a new time no longer fits. */
const ARRIVAL_CARD_MS = 24 * 3_600_000;

/**
 * The staff side of the machines: the open decision cards, and a staff decision run through the engine,
 * then said to the customer (the estimate, a rejection reason, the hold and what is still missing).
 */
@Injectable()
export class BotCardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly teller: CustomerTeller,
    private readonly pick: SlotPick,
    private readonly settings: SettingsService,
    private readonly files: CardFiles,
    private readonly blacklist: CustomerBlacklist,
    private readonly newTimes: NewTimeOffers,
    private readonly quote: ProjectQuote,
  ) {}

  async list(): Promise<BotCardsDtoShape> {
    const [requests, deposits, forms, settlements, arrivals] = await Promise.all([
      this.prisma.bookingRequest.findMany({
        where: { state: { in: ['awaiting_estimate', 'awaiting_staff'] } },
        include: { customer: { select: { name: true } }, staff: { select: { name: true } } },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.deposit.findMany({
        where: { state: 'proof_received' },
        include: {
          appointment: { select: { customerId: true, startTime: true, participant: true, customer: { select: { name: true } } } },
          proofs: { where: { status: 'pending_verification' }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, receiptUrl: true } },
        },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.healthForm.findMany({
        where: { state: 'staff_review' },
        include: { customer: { select: { name: true } }, appointment: { select: { participant: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.deposit.findMany({
        where: { state: 'to_settle' },
        include: { appointment: { select: { customerId: true, startTime: true, kind: true, participant: true, customer: { select: { name: true } }, staff: { select: { name: true } } } } },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.appointment.findMany({
        where: { status: 'confirmed', arrivalAskedAt: { gte: new Date(Date.now() - ARRIVAL_CARD_MS) } },
        include: { customer: { select: { name: true } }, staff: { select: { name: true } } },
        orderBy: { arrivalAskedAt: 'asc' },
      }),
    ]);
    const cards: Omit<BotCardDto, 'conversationId' | 'referenceImages' | 'healthAnswers' | 'customerBlacklist'>[] = [
      ...requests.map((r) => {
        const kind: CardKind = r.state === 'awaiting_estimate' ? 'estimate' : 'approval';
        return {
          kind,
          entityId: r.id,
          customerId: r.customerId,
          customerName: r.customer.name,
          participant: r.participant,
          since: r.updatedAt.toISOString(),
          actions: [...CARD_ACTIONS[kind]],
          appointmentKind: r.kind,
          artistName: r.staff?.name ?? null,
          start: r.proposedStart?.toISOString() ?? null,
          details: bookingRequestDetailsSchema.parse(r.details ?? {}),
          estimate: r.kind !== 'consultation' && r.estimate !== null ? bookingEstimateSchema.parse(r.estimate) : null,
          amount: null,
          receiptUrl: null,
          flagged: null,
        };
      }),
      ...deposits.map((d) => ({
        kind: 'proof' as const,
        entityId: d.id,
        customerId: d.appointment.customerId,
        customerName: d.appointment.customer.name,
        participant: d.appointment.participant,
        since: d.updatedAt.toISOString(),
        actions: [...CARD_ACTIONS.proof],
        appointmentKind: null,
        artistName: null,
        start: d.appointment.startTime.toISOString(),
        details: null,
        estimate: null,
        amount: d.amount,
        receiptUrl: d.proofs[0]?.receiptUrl ?? null,
        flagged: null,
      })),
      ...forms.map((f) => ({
        kind: 'health_form' as const,
        entityId: f.id,
        customerId: f.customerId,
        customerName: f.customer.name,
        participant: f.appointment?.participant ?? null,
        since: f.createdAt.toISOString(),
        actions: [...CARD_ACTIONS.health_form],
        appointmentKind: null,
        artistName: null,
        start: null,
        details: null,
        estimate: null,
        amount: null,
        receiptUrl: null,
        flagged: f.flagged,
      })),
      ...settlements.map((d) => ({
        kind: 'settlement' as const,
        entityId: d.id,
        customerId: d.appointment.customerId,
        customerName: d.appointment.customer.name,
        participant: d.appointment.participant,
        since: d.updatedAt.toISOString(),
        actions: [...CARD_ACTIONS.settlement],
        appointmentKind: d.appointment.kind,
        artistName: d.appointment.staff?.name ?? null,
        start: d.appointment.startTime.toISOString(),
        details: null,
        estimate: null,
        amount: d.amount,
        receiptUrl: null,
        flagged: null,
      })),
      ...arrivals.map((a) => ({
        kind: 'arrival' as const,
        entityId: a.id,
        customerId: a.customerId,
        customerName: a.customer.name,
        participant: a.participant,
        since: a.arrivalAskedAt!.toISOString(),
        actions: [...CARD_ACTIONS.arrival],
        appointmentKind: a.kind,
        artistName: a.staff?.name ?? null,
        start: a.startTime.toISOString(),
        details: null,
        estimate: null,
        amount: null,
        receiptUrl: null,
        flagged: null,
      })),
    ];
    const conversations = await this.prisma.conversation.findMany({
      where: { customerId: { in: [...new Set(cards.map((c) => c.customerId))] } },
      select: { id: true, customerId: true },
    });
    const answersOf = new Map(
      forms.map((f) => [
        f.id,
        buildQuestionAnswerList({ answers: f.answers as Record<string, unknown> | null }).map((q) => ({ question: q.question, answer: q.answer, alert: q.isAlert === true })),
      ]),
    );
    const conversationOf = new Map(conversations.map((c) => [c.customerId, c.id]));
    const marks = await this.blacklist.marksOf(cards.map((c) => c.customerId));
    return {
      cards: await Promise.all(
        cards.map(async (c) => ({
          ...c,
          conversationId: conversationOf.get(c.customerId) ?? null,
          customerBlacklist: marks.get(c.customerId) ?? null,
          healthAnswers: c.kind === 'health_form' ? (answersOf.get(c.entityId) ?? []) : [],
          receiptUrl: await this.files.receiptLink(c.receiptUrl),
          referenceImages: await this.files.links(c.details?.references ?? []),
        })),
      ),
    };
  }

  /**
   * Runs a staff decision; refuses an action the card does not take or a card that is no longer open (409).
   * Returns the card's customer.
   */
  async act(kind: CardKind, id: string, action: CardAction, staff: AuthUser): Promise<string> {
    if (!CARD_ACTIONS[kind].includes(action.action)) throw domainError('bot_card_action_invalid');
    const { result: customerId, steps } = await this.engine.run(async (tx, steps) => {
      const customer = await this.dispatch(tx, steps, kind, id, action, staff);
      // B-95: "I'll talk to them" leaves the form in review and only hands the conversation over: still a decision.
      const moved = steps.some((s) => s.to !== s.from || s.event === 'created' || s.effects.length > 0);
      if (!moved) throw domainError('bot_card_not_open');
      // Arrived: they are in the studio, and there is nothing for the bot to go on with.
      if (action.action !== 'arrived') await this.backToBot(tx, steps, customer, staff.id);
      return customer;
    });
    if (kind === 'arrival') {
      if (action.action === 'no_show') await this.newTimes.afterNoShow(id);
      return customerId;
    }
    await this.teller.tell(steps, 'staff', customerId, await this.savedDay(steps, customerId));
    await this.quote.recordSaid(steps);
    return customerId;
  }

  /** The end of the customer's conversation: what a decision made the bot say. */
  async recent(customerId: string) {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, select: { id: true } });
    if (!conversation) return { conversationId: null, recent: [] };
    const rows = await this.prisma.message.findMany({ where: { conversationId: conversation.id }, orderBy: { timestamp: 'desc' }, take: 6 });
    return { conversationId: conversation.id, recent: rows.reverse().map((m) => ({ from: m.senderType ?? m.direction, body: m.body, at: m.timestamp.toISOString() })) };
  }

  /** B4: a move that asks for a slot (the estimate, "needs a consultation") first checks the day the customer named before. */
  private async savedDay(steps: readonly EngineStep[], customerId: string): Promise<TellExtra> {
    const asking = steps.find((s) => s.entity === 'booking_requests' && s.effects.includes('ask_slot'));
    if (!asking) return {};
    const artists = await this.prisma.staff.findMany({ where: { active: true }, select: { id: true } });
    const saved = await this.pick.savedOffer(asking.id, { artists, customerId, now: new Date() });
    return saved ? { ...(saved.lost ? { lost: saved.lost } : { offered: saved.offered ?? [] }), slotNote: saved.slotNote, askedBefore: saved.asked } : {};
  }

  /**
   * BC-066: staff answered what the bot was waiting for, so the bot carries on with the customer (Roee, 2026-12-16),
   * also when the bot had handed the conversation over to ask it. A decision that hands it to staff (H7) keeps it there;
   * a pause or a block is left alone.
   */
  async backToBot(tx: Tx, steps: EngineStep[], customerId: string, staffId: string): Promise<void> {
    const toStaff = (s: EngineStep) =>
      (s.entity === 'conversations' && s.to === 'staff') || s.effects.includes('hand_to_staff') || (s.entity === 'health_forms' && s.effects.includes('reject_appointment'));
    if (steps.some(toStaff)) return;
    const conversation = await tx.conversation.findUnique({ where: { customerId }, select: { id: true, control: true } });
    if (conversation?.control === 'staff') await this.engine.conversationControl(tx, steps, conversation.id, 'returned_to_bot', 'staff', undefined, staffId);
  }

  private async dispatch(tx: Tx, steps: EngineStep[], kind: CardKind, id: string, a: CardAction, staff: AuthUser): Promise<string> {
    if (kind === 'estimate' || kind === 'approval') {
      const r = await tx.bookingRequest.findUnique({ where: { id } });
      if (!r) throw domainError('bot_card_not_open');
      const settings = await this.settings.get();
      const facts = requestFacts({
        kind: r.kind === 'consultation' || r.kind === 'session' ? r.kind : null,
        details: bookingRequestDetailsSchema.parse(r.details ?? {}),
        bigPiece: false,
        slotCheck: 'ok',
        staffApproval: settings.staffApprovalBeforeHold,
      });
      const go = (event: Parameters<BookingEngineService['bookingRequest']>[3], data = {}) =>
        this.engine.bookingRequest(tx, steps, id, event, facts, 'staff', data);
      switch (a.action) {
        // R11: a tattoo with no artist chosen goes to whoever on staff answers the card.
        case 'estimate':
          await go('staff_estimated', { estimate: await this.quote.withPaid(tx, r.projectId, a.estimate), ...(r.staffId ? {} : { staffId: staff.id }) });
          break;
        case 'needs_consultation':
          await go('staff_needs_consultation', { kind: 'consultation', ...(r.staffId ? {} : { staffId: staff.id }) });
          break;
        case 'decline': {
          // B-22: the artist who said no is not offered again for this request.
          const details = bookingRequestDetailsSchema.parse(r.details ?? {});
          const declinedArtists = [...new Set([...(details.declinedArtists ?? []), ...(r.staffId ? [r.staffId] : [])])];
          await go('staff_declined', { staffId: null, details: { ...details, declinedArtists } });
          break;
        }
        case 'approve':
          await go('staff_approved');
          break;
        case 'propose_slot':
          await go('staff_proposed_slot', { proposedStart: new Date(a.start) });
          break;
        case 'reject': {
          const text = rejectionText(a);
          if (!text) throw domainError('bot_card_action_invalid', 'כתבו ללקוח את סיבת הדחייה.');
          await go('staff_rejected', { staffRejectionReason: text, proposedStart: null });
          break;
        }
        default:
          throw domainError('bot_card_action_invalid');
      }
      return r.customerId;
    }
    if (kind === 'settlement') {
      const d = await tx.deposit.findUnique({ where: { id }, include: { appointment: { select: { customerId: true } } } });
      if (!d) throw domainError('bot_card_not_open');
      const event = a.action === 'refund' ? 'staff_refunded' : a.action === 'forfeit' ? 'staff_forfeited' : 'staff_credited';
      await this.engine.deposit(tx, steps, id, event, 'staff', staff.id);
      return d.appointment.customerId;
    }
    if (kind === 'arrival') {
      const appointment = await tx.appointment.findUnique({ where: { id }, select: { customerId: true, arrivalAskedAt: true } });
      if (!appointment?.arrivalAskedAt) throw domainError('bot_card_not_open');
      await this.engine.appointment(tx, steps, id, a.action === 'arrived' ? 'staff_marked_arrived' : 'staff_marked_no_show', 'staff', { arrivalAskedAt: null });
      return appointment.customerId;
    }
    if (kind === 'proof') {
      const d = await tx.deposit.findUnique({ where: { id }, include: { appointment: { select: { customerId: true } } } });
      if (!d) throw domainError('bot_card_not_open');
      const event = a.action === 'verify' ? 'staff_verified' : a.action === 'reject' ? 'staff_rejected' : 'staff_marked_unrelated';
      await this.engine.deposit(tx, steps, id, event, 'staff', staff.id);
      return d.appointment.customerId;
    }
    const f = await tx.healthForm.findUnique({ where: { id } });
    if (!f) throw domainError('bot_card_not_open');
    const event = a.action === 'approve' ? 'staff_approved' : a.action === 'reject' ? 'staff_rejected' : 'staff_will_talk';
    await this.engine.healthForm(tx, steps, id, event, { flagged: f.flagged }, 'staff', {}, staff.id);
    return f.customerId;
  }

}
