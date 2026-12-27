import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { type BotQuestion, readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { type ConversationWithCustomer, CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { ConversationControlService } from '../../../domain/conversations/control/control.service.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { type EngineStep, isWaitlistNotice } from '../booking-engine.rules.js';
import type { SlotCheck } from '../slots/slot.rules.js';
import { questionAfter } from '../turn/question.rules.js';
import type { TurnResult } from '../turn/decision/decision.rules.js';
import { TurnReads } from '../turn/reads.service.js';
import { ResponderService } from './responder.service.js';
import { RichSender } from './rich/rich-sender.service.js';
import type { TemplateMessage } from './template.rules.js';

/** What a move outside a customer turn offers next. */
export interface TellExtra {
  /** A slot that stopped being free under the customer (R47): said with its alternatives, and kept for the waitlist. */
  lost?: { check: SlotCheck; wanted: Date };
  /** Free slots offered as a list (A20). */
  offered?: Date[];
  /** B4: what the slots offered say about a day the customer named before (a full day, its part). */
  slotNote?: TurnResult['slotNote'];
  /** B4: the customer's words for that day, a fact for the reply. */
  askedBefore?: string | null;
}

const isWindowClosed = (error: unknown) =>
  error instanceof HttpException && (error.getResponse() as { code?: string }).code === 'whatsapp_window_closed';

/**
 * Tells the customer what a move they did not make means for them: a staff decision on a card, or a timer
 * (reminders, a nudge, an expired hold). A staff decision is said also when the bot is off or staff control the
 * conversation; while it is paused the message waits for staff as a draft, and a blocked customer gets nothing. A
 * timer is said unless the bot is off or the conversation is paused or blocked; while staff control the conversation
 * only studio texts go out (C6), never a phrased one.
 */
@Injectable()
export class CustomerTeller {
  private readonly logger = new Logger(CustomerTeller.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly responder: ResponderService,
    private readonly messenger: CustomerMessenger,
    private readonly questions: BotQuestionService,
    private readonly notifications: NotificationsService,
    private readonly control: ConversationControlService,
    private readonly log: BotTurnLogService,
    private readonly reads: TurnReads,
    private readonly simulationRuns: SimulationRuns,
    private readonly rich: RichSender,
  ) {}

  async tell(all: readonly EngineStep[], by: 'staff' | 'timer', customer?: string, extra: TellExtra = {}): Promise<void> {
    // Waitlist offers and endings belong to another customer; `tellWaitlist` says them.
    const steps = all.filter((s) => !isWaitlistNotice(s));
    const customerId = customer ?? (await this.customerOf(steps));
    if (!customerId) return;
    await this.say(steps, by, customerId, extra);
  }

  /** A waitlist offer, removal or expiry, to that entry's customer (docs/bot-spec/05); said like a timer message. */
  async tellWaitlist(step: EngineStep): Promise<boolean> {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id: step.id }, select: { customerId: true } });
    return entry ? this.say([step], 'timer', entry.customerId) : false;
  }

  /** Whether the message reached the customer (or waits for staff as a draft). */
  private async say(steps: readonly EngineStep[], by: 'staff' | 'timer', customerId: string, extra: TellExtra = {}): Promise<boolean> {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, include: { customer: true } });
    if (!conversation) return false;
    const settings = await this.settings.get();
    const level = conversation.botLevelOverride ?? settings.botLevel;
    if (conversation.control === 'blocked') return false;
    if (by === 'timer' && (level === 'off' || conversation.control === 'paused')) return false;

    const requestId = steps.find((s) => s.entity === 'booking_requests')?.id ?? null;
    // B-22: an artist who turned the request down is not listed for it again.
    const request = requestId ? await this.prisma.bookingRequest.findUnique({ where: { id: requestId }, select: { details: true } }) : null;
    const declined = bookingRequestDetailsSchema.parse(request?.details ?? {}).declinedArtists ?? [];
    const artists = await this.prisma.staff.findMany({ where: { active: true, id: { notIn: declined } }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } });
    const { lost, offered } = extra;
    const asked = questionAfter({ do: 'external' }, steps, {
      requestId,
      artists,
      offeredSlots: lost?.check.alternatives ?? offered ?? [],
      targets: [],
      askedAt: new Date().toISOString(),
      previous: readBotQuestion(conversation.botQuestion),
      wanted: lost?.wanted ?? null,
    });
    const question = (await this.nextSessionQuestion(steps)) ?? asked;
    const turn = { decision: { do: 'external' as const }, steps: [...steps], slot: lost?.check ?? null, question, faqAnswer: null, reading: null, slotNote: extra.slotNote ?? null, askedBefore: extra.askedBefore ?? null };
    // B-58: in the conversation's language, the template too.
    // BC-084: a staff decision's message is worded knowing the conversation (what staff and the customer already said).
    const history = by === 'staff' ? await this.reads.history(conversation.id) : [];
    const windowClosed = conversation.whatsappWindowExpiresAt !== null && conversation.whatsappWindowExpiresAt < new Date();
    const textOnly = windowClosed || level === 'supervised' || conversation.control === 'paused';
    const worded = await this.simulationRuns.pay(conversation.customer.phone, () =>
      this.responder.compose(turn, conversation.customer.name || null, { conversationId: conversation.id, textOnly, fixedOnly: by === 'timer' && conversation.control !== 'bot', language: conversation.language, ...(history.length ? { history } : {}) }),
    );
    if (worded.over) return false;
    const reply = worded.value;
    await this.prisma.$transaction((tx) => this.questions.set(tx, conversation.id, question));
    if (!reply.text) return false;
    // B-32: the wording was blocked and the fallback goes out: staff take the conversation and are told.
    if (reply.needsStaff && conversation.control === 'bot') await this.handToStaff(conversation);
    // C11: nothing goes out while the conversation is paused; staff see what their decision would have said and may send it.
    if (conversation.control === 'paused') {
      await this.keepDraft(conversation, by, reply.text);
      return true;
    }
    // B-29: at the supervised level the bot's own wording waits for staff, a timer's or a card's like a turn's.
    if (level === 'supervised' && conversation.control === 'bot' && reply.phrased && !reply.needsStaff) {
      await this.keepDraft(conversation, by, reply.text);
      return true;
    }
    if (by === 'timer' && windowClosed) return this.viaTemplate(conversation, reply.template ?? null, reply.text);
    // BC-192: a staff decision has its template too. When that does not go out, the send below fails and staff see why.
    if (windowClosed && reply.template && (await this.sentAsTemplate(conversation, reply.template, reply.text))) return true;
    try {
      for (const message of reply.messages) await this.messenger.sendText(conversation, message, { senderType: 'ai_bot' });
      await this.rich.send(conversation.id, reply.rich);
      return true;
    } catch (error) {
      if (by === 'staff') throw error;
      // The window closed though the stored expiry said it was open: try the template.
      if (isWindowClosed(error)) return this.viaTemplate(conversation, reply.template ?? null, reply.text);
      this.logger.warn(`conv=${conversation.id} timer message not sent: ${String(error)}`);
      return false;
    }
  }

  private async handToStaff(conversation: ConversationWithCustomer): Promise<void> {
    await this.prisma.$transaction((tx) => this.control.move(tx, conversation.id, 'bot_escalated', 'system', undefined, undefined, 'unhandled_query', 'הנוסח של הבוט להודעה אוטומטית נחסם ונשלח נוסח כללי. צריך לענות ללקוח.'));
    await this.notifications
      .create({ title: 'הבוט העביר שיחה לצוות', message: `ההודעה ל${conversation.customer.name || 'לקוח'} לא נוסחה כמו שצריך ונשלח נוסח כללי. השיחה עברה אליכם.`, type: 'warning', link: conversationLink(conversation.id) })
      .catch(() => null);
  }

  private async keepDraft(conversation: ConversationWithCustomer, by: 'staff' | 'timer', text: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const id = await this.log.record(tx, { conversationId: conversation.id, messageId: null, focus: null, question: null, interpretation: null, decision: { do: 'external', by }, costUsd: null });
      await this.log.draft(tx, id, text);
    });
    await this.notifications
      .create({ title: 'טיוטה של הבוט מחכה לאישור', message: `${conversation.control === 'paused' ? 'השיחה מושהית. ההודעה' : 'הודעה'} ל${conversation.customer.name || 'לקוח'} מחכה שתשלחו, תערכו או תמחקו.`, type: 'info', link: conversationLink(conversation.id) })
      .catch(() => null);
  }

  /** A timer message after the 24-hour window: its approved template, or staff are told it did not go out. The move stands either way. */
  private async viaTemplate(conversation: ConversationWithCustomer, template: TemplateMessage | null, text: string): Promise<boolean> {
    if (template && (await this.sentAsTemplate(conversation, template, text))) return true;
    await this.notifications
      .create({
        title: 'הודעה ללקוח לא נשלחה',
        message: `עברו 24 שעות מההודעה האחרונה של ${conversation.customer.name || conversation.customer.phone || 'הלקוח'}, ו${template ? `התבנית ${template.name} נכשלה` : 'אין תבנית להודעה הזו'}. כדאי לשלוח בעצמכם.`,
        type: 'warning',
        link: `/conversations/${conversation.id}`,
      })
      .catch(() => null);
    return false;
  }

  private async sentAsTemplate(conversation: ConversationWithCustomer, template: TemplateMessage, text: string): Promise<boolean> {
    try {
      await this.messenger.sendTemplate(conversation, template, text, { senderType: 'ai_bot' });
      return true;
    } catch (error) {
      this.logger.warn(`conv=${conversation.id} template ${template.name} failed: ${String(error)}`);
      return false;
    }
  }

  /** A24: after healing the bot asks whether to book the project's next session; yes or no reads like R4. */
  private async nextSessionQuestion(steps: readonly EngineStep[]): Promise<BotQuestion | null> {
    const step = steps.find((s) => s.effects.includes('offer_next_session'));
    if (!step) return null;
    const a = await this.prisma.appointment.findUnique({ where: { id: step.id }, select: { projectId: true } });
    return a ? { kind: 'next_session', target: { entity: 'project', id: a.projectId }, options: [], askedAt: new Date().toISOString() } : null;
  }

  private async customerOf(steps: readonly EngineStep[]): Promise<string | null> {
    for (const s of steps) {
      if (s.entity === 'booking_requests') return (await this.prisma.bookingRequest.findUnique({ where: { id: s.id }, select: { customerId: true } }))?.customerId ?? null;
      if (s.entity === 'appointments') return (await this.prisma.appointment.findUnique({ where: { id: s.id }, select: { customerId: true } }))?.customerId ?? null;
    }
    return null;
  }
}
