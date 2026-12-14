import { HttpException, Injectable, Logger } from '@nestjs/common';
import { BotQuestionService } from '../../../domain/conversations/bot-question/bot-question.service.js';
import { type BotQuestion, readBotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { type ConversationWithCustomer, CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { type EngineStep, isWaitlistNotice } from '../booking-engine.rules.js';
import type { SlotCheck } from '../slots/slot.rules.js';
import { questionAfter } from '../turn/question.rules.js';
import { ResponderService } from './responder.service.js';
import type { TemplateMessage } from './template.rules.js';

/** What a move outside a customer turn offers next. */
export interface TellExtra {
  /** A slot that stopped being free under the customer (R47): said with its alternatives, and kept for the waitlist. */
  lost?: { check: SlotCheck; wanted: Date };
  /** Free slots offered as a list (A20). */
  offered?: Date[];
}

const isWindowClosed = (error: unknown) =>
  error instanceof HttpException && (error.getResponse() as { code?: string }).code === 'whatsapp_window_closed';

/**
 * Tells the customer what a move they did not make means for them: a staff decision on a card, or a timer
 * (reminders, a nudge, an expired hold). A staff decision is always said. A timer is said unless the bot
 * is off or the conversation is paused or blocked; while staff control the conversation only studio texts
 * go out (C6), never a phrased one.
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
  ) {}

  async tell(all: readonly EngineStep[], by: 'staff' | 'timer', customer?: string, extra: TellExtra = {}): Promise<void> {
    // Waitlist offers and endings belong to another customer; `tellWaitlist` says them.
    const steps = all.filter((s) => !isWaitlistNotice(s));
    const customerId = customer ?? (await this.customerOf(steps));
    if (!customerId) return;
    await this.say(steps, by, customerId, extra);
  }

  /** A waitlist offer, removal or expiry, to that entry's customer (docs/bot-spec/05); said like a timer message. */
  async tellWaitlist(step: EngineStep): Promise<void> {
    const entry = await this.prisma.waitlistEntry.findUnique({ where: { id: step.id }, select: { customerId: true } });
    if (entry) await this.say([step], 'timer', entry.customerId);
  }

  private async say(steps: readonly EngineStep[], by: 'staff' | 'timer', customerId: string, { lost, offered }: TellExtra = {}): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, include: { customer: true } });
    if (!conversation) return;
    const settings = await this.settings.get();
    const level = conversation.botLevelOverride ?? settings.botLevel;
    if (by === 'timer' && (level === 'off' || conversation.control === 'paused' || conversation.control === 'blocked')) return;

    const requestId = steps.find((s) => s.entity === 'booking_requests')?.id ?? null;
    const artists = await this.prisma.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, portfolioUrl: true } });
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
    const turn = { decision: { do: 'external' as const }, steps: [...steps], slot: lost?.check ?? null, question, faqAnswer: null, reading: null };
    const reply = await this.responder.compose(turn, conversation.customer.name || null, { fixedOnly: by === 'timer' && conversation.control !== 'bot' });
    await this.prisma.$transaction((tx) => this.questions.set(tx, conversation.id, question));
    if (!reply.text) return;
    const windowClosed = conversation.whatsappWindowExpiresAt !== null && conversation.whatsappWindowExpiresAt < new Date();
    if (by === 'timer' && windowClosed) return this.viaTemplate(conversation, reply.template ?? null, reply.text);
    try {
      await this.messenger.sendText(conversation, reply.text, { senderType: 'ai_bot' });
    } catch (error) {
      if (by === 'staff') throw error;
      // The window closed though the stored expiry said it was open: try the template.
      if (isWindowClosed(error)) return this.viaTemplate(conversation, reply.template ?? null, reply.text);
      this.logger.warn(`conv=${conversation.id} timer message not sent: ${String(error)}`);
    }
  }

  /** A timer message after the 24-hour window: its approved template, or staff are told it did not go out. The move stands either way. */
  private async viaTemplate(conversation: ConversationWithCustomer, template: TemplateMessage | null, text: string): Promise<void> {
    if (template) {
      try {
        await this.messenger.sendTemplate(conversation, template, text, { senderType: 'ai_bot' });
        return;
      } catch (error) {
        this.logger.warn(`conv=${conversation.id} template ${template.name} failed: ${String(error)}`);
      }
    }
    await this.notifications
      .create({
        title: 'הודעה ללקוח לא נשלחה',
        message: `עברו 24 שעות מההודעה האחרונה של ${conversation.customer.name || conversation.customer.phone || 'הלקוח'}, ו${template ? `התבנית ${template.name} נכשלה` : 'אין תבנית להודעה הזו'}. כדאי לשלוח בעצמכם.`,
        type: 'warning',
        link: `/conversations/${conversation.id}`,
      })
      .catch(() => null);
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
