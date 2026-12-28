import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { Appointment } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BotQuestionService } from '../../conversations/bot-question/bot-question.service.js';
import { conversationLink } from '../../notifications/notifications.rules.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { type ConversationWithCustomer, CustomerMessenger } from '../../whatsapp/customer-messenger.service.js';
import { type CustomerTold, moveMessage, type MoveMessageText, moveNews } from './move-message.rules.js';

type Edited = Pick<Appointment, 'id' | 'customerId' | 'status' | 'startTime' | 'staffId' | 'lifecycleSent'>;

const isWindowClosed = (error: unknown) =>
  error instanceof HttpException && (error.getResponse() as { code?: string }).code === 'whatsapp_window_closed';

/**
 * BC-199: tells the customer what an edit of staff changed in their appointment. The words are fixed, so they go out
 * whoever holds the conversation and also with the bot off; only a blocked customer hears nothing. The edit already
 * happened: nothing here fails it, and staff are told when the message did not go out.
 */
@Injectable()
export class MoveMessenger {
  private readonly logger = new Logger(MoveMessenger.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messenger: CustomerMessenger,
    private readonly questions: BotQuestionService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** To run after the edit committed. `not_asked` when it changed nothing the customer needs to hear. */
  async afterEdit(before: Edited, after: Edited): Promise<CustomerTold> {
    const news = moveNews(before, after);
    if (!news) return 'not_asked';
    const staff = await this.prisma.staff.findMany({ where: { id: { in: [before.staffId, after.staffId].filter((id): id is string => id !== null) } }, select: { id: true, name: true } });
    const nameOf = (id: string | null) => staff.find((s) => s.id === id)?.name ?? null;
    return this.tell(
      after.customerId,
      (conversation) =>
        moveMessage({
          news,
          language: conversation.language,
          name: conversation.customer.name,
          artistName: nameOf(after.staffId),
          previousArtist: nameOf(before.staffId),
          start: after.startTime,
          timeChanged: before.startTime.getTime() !== after.startTime.getTime(),
        }),
      news === 'artist' ? after.id : null,
    );
  }

  /** `asksAbout`: the appointment whose new artist the message asks about, for the bot to read the answer. */
  async tell(customerId: string, compose: (conversation: ConversationWithCustomer) => MoveMessageText | { text: string; template: null }, asksAbout: string | null = null): Promise<CustomerTold> {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, include: { customer: true } });
    if (!conversation) return 'no_conversation';
    if (conversation.control === 'blocked') return 'blocked';
    const told = await this.send(conversation, compose(conversation));
    if (told === 'sent' && asksAbout) await this.expectAnswer(conversation, asksAbout);
    if (told !== 'sent') await this.tellStaff(conversation, told);
    return told;
  }

  private async send(conversation: ConversationWithCustomer, message: MoveMessageText | { text: string; template: null }): Promise<CustomerTold> {
    const expires = conversation.whatsappWindowExpiresAt;
    if (!expires || expires >= new Date()) {
      try {
        await this.messenger.sendText(conversation, message.text, { senderType: 'ai_bot' });
        return 'sent';
      } catch (error) {
        // The window may have closed though the stored expiry said it was open: the template is tried.
        if (!isWindowClosed(error)) {
          this.logger.warn(`conv=${conversation.id} the customer was not told of the change: ${String(error)}`);
          return 'failed';
        }
      }
    }
    if (!message.template) return 'window_closed';
    try {
      await this.messenger.sendTemplate(conversation, message.template, message.text, { senderType: 'ai_bot' });
      return 'sent';
    } catch (error) {
      this.logger.warn(`conv=${conversation.id} template ${message.template.name} failed: ${String(error)}`);
      return 'window_closed';
    }
  }

  /** A bot that will read the answer waits for it. With staff in the conversation, or the bot off, they read it themselves. */
  private async expectAnswer(conversation: ConversationWithCustomer, appointmentId: string): Promise<void> {
    const level = conversation.botLevelOverride ?? (await this.settings.get()).botLevel;
    if (conversation.control !== 'bot' || level === 'off') return;
    await this.prisma.$transaction((tx) =>
      this.questions.set(tx, conversation.id, { kind: 'artist_change', target: { entity: 'appointment', id: appointmentId }, options: [], askedAt: new Date().toISOString() }),
    );
  }

  private async tellStaff(conversation: ConversationWithCustomer, told: CustomerTold): Promise<void> {
    const who = conversation.customer.name || conversation.customer.phone || 'הלקוח';
    const why = told === 'window_closed' ? 'עברו 24 שעות מההודעה האחרונה שלו, והתבנית לא יצאה' : 'וואטסאפ לא קיבל את ההודעה';
    await this.notifications
      .create({ title: 'הודעה ללקוח לא נשלחה', message: `התור של ${who} השתנה, והלקוח לא קיבל על זה הודעה: ${why}. כדאי לעדכן אותו בעצמכם.`, type: 'warning', link: conversationLink(conversation.id) })
      .catch((error: unknown) => this.logger.warn(`notice failed: ${String(error)}`));
  }
}
