import { Injectable } from '@nestjs/common';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { ResponderService } from '../reply/responder.service.js';
import { questionAfter } from '../turn/question.rules.js';
import { requestFacts } from '../turn/request.rules.js';
import { type CardAction, CARD_ACTIONS, type CardKind, rejectionText } from './cards.rules.js';
import type { BotCardDto, BotCardsDtoShape } from './cards.dto.js';

/**
 * The staff side of the machines: the open decision cards, and a staff decision run through the engine,
 * then said to the customer (the estimate, a rejection reason, the hold and what is still missing).
 */
@Injectable()
export class BotCardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly responder: ResponderService,
    private readonly messenger: CustomerMessenger,
    private readonly questions: BotQuestionService,
    private readonly settings: SettingsService,
  ) {}

  async list(): Promise<BotCardsDtoShape> {
    const [requests, deposits, forms] = await Promise.all([
      this.prisma.bookingRequest.findMany({
        where: { state: { in: ['awaiting_estimate', 'awaiting_staff'] } },
        include: { customer: { select: { name: true } }, staff: { select: { name: true } } },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.deposit.findMany({
        where: { state: 'proof_received' },
        include: {
          appointment: { select: { customerId: true, startTime: true, customer: { select: { name: true } } } },
          proofs: { where: { status: 'pending_verification' }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, receiptUrl: true } },
        },
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.healthForm.findMany({
        where: { state: 'staff_review' },
        include: { customer: { select: { name: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const cards: BotCardDto[] = [
      ...requests.map((r) => {
        const kind: CardKind = r.state === 'awaiting_estimate' ? 'estimate' : 'approval';
        return {
          kind,
          entityId: r.id,
          customerId: r.customerId,
          customerName: r.customer.name,
          since: r.updatedAt.toISOString(),
          actions: [...CARD_ACTIONS[kind]],
          appointmentKind: r.kind,
          artistName: r.staff?.name ?? null,
          start: r.proposedStart?.toISOString() ?? null,
          details: bookingRequestDetailsSchema.parse(r.details ?? {}),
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
        since: d.updatedAt.toISOString(),
        actions: [...CARD_ACTIONS.proof],
        appointmentKind: null,
        artistName: null,
        start: d.appointment.startTime.toISOString(),
        details: null,
        amount: d.amount,
        receiptUrl: d.proofs[0]?.receiptUrl ?? null,
        flagged: null,
      })),
      ...forms.map((f) => ({
        kind: 'health_form' as const,
        entityId: f.id,
        customerId: f.customerId,
        customerName: f.customer.name,
        since: f.createdAt.toISOString(),
        actions: [...CARD_ACTIONS.health_form],
        appointmentKind: null,
        artistName: null,
        start: null,
        details: null,
        amount: null,
        receiptUrl: null,
        flagged: f.flagged,
      })),
    ];
    return { cards };
  }

  /** Runs a staff decision; refuses an action the card does not take or a card that is no longer open (409). */
  async act(kind: CardKind, id: string, action: CardAction, staff: AuthUser): Promise<void> {
    if (!CARD_ACTIONS[kind].includes(action.action)) throw domainError('bot_card_action_invalid');
    const { result: customerId, steps } = await this.engine.run(async (tx, steps) => {
      const customer = await this.dispatch(tx, steps, kind, id, action, staff);
      const moved = steps.some((s) => s.to !== s.from || s.event === 'created');
      if (!moved) throw domainError('bot_card_not_open');
      return customer;
    });
    await this.tellCustomer(customerId, steps);
  }

  private async dispatch(tx: Tx, steps: EngineStep[], kind: CardKind, id: string, a: CardAction, staff: AuthUser): Promise<string> {
    if (kind === 'estimate' || kind === 'approval') {
      const r = await tx.bookingRequest.findUnique({ where: { id } });
      if (!r) throw domainError('bot_card_not_open');
      const [settings, activeArtists] = await Promise.all([this.settings.get(), tx.staff.count({ where: { active: true } })]);
      const facts = requestFacts({
        kind: r.kind === 'consultation' || r.kind === 'session' ? r.kind : null,
        details: bookingRequestDetailsSchema.parse(r.details ?? {}),
        bigPiece: false,
        activeArtists,
        slotCheck: 'ok',
        staffApproval: settings.staffApprovalBeforeHold,
      });
      const go = (event: Parameters<BookingEngineService['bookingRequest']>[3], data = {}) =>
        this.engine.bookingRequest(tx, steps, id, event, facts, 'staff', data);
      switch (a.action) {
        case 'estimate':
          await go('staff_estimated', { estimate: a.estimate });
          break;
        case 'needs_consultation':
          await go('staff_needs_consultation', { kind: 'consultation' });
          break;
        case 'decline':
          await go('staff_declined', { staffId: null });
          break;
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

  /** Says what the decision changed for the customer, and stores what the bot now waits for. */
  private async tellCustomer(customerId: string, steps: EngineStep[]): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, include: { customer: true } });
    if (!conversation) return;
    const requestId = steps.find((s) => s.entity === 'booking_requests')?.id ?? null;
    const artists = await this.prisma.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } });
    const question = questionAfter({ do: 'external' }, steps, { requestId, artists, offeredSlots: [], targets: [], askedAt: new Date().toISOString(), previous: null });
    const reply = await this.responder.compose({ decision: { do: 'external' }, steps, slot: null, question, faqAnswer: null, reading: null }, conversation.customer.name || null);
    await this.prisma.$transaction((tx) => this.questions.set(tx, conversation.id, question));
    if (reply.text) await this.messenger.sendText(conversation, reply.text, { senderType: 'ai_bot' });
  }
}
