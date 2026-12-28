import { Injectable, Logger } from '@nestjs/common';
import type { BotLanguage, Customer } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  ERROR_PROXIMITY_TEST_RECIPIENT,
  ERROR_REENGAGEMENT_REQUIRED,
  WhatsAppApiError,
  type TemplateComponent,
} from '../../../integrations/whatsapp/whatsapp.client.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { TemplateWordings } from '../../../domain/whatsapp/templates/wordings.service.js';
import { WhatsAppErrorLog } from '../../../domain/whatsapp/whatsapp-error-log.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';

export interface DispatchParams {
  customer: Pick<Customer, 'id' | 'name' | 'phone'>;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
  language?: BotLanguage;
}

/** Sends one automatic message to a customer and records it in their conversation. */
@Injectable()
export class LifecycleMessageDispatcher {
  private readonly logger = new Logger(LifecycleMessageDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
    private readonly conversations: ConversationsService,
    private readonly notifications: NotificationsService,
    private readonly errors: WhatsAppErrorLog,
    private readonly wordings: TemplateWordings,
  ) {}

  /** True when the message went out (or there is no WhatsApp to send through); false when it should be retried. */
  async dispatch(params: DispatchParams): Promise<boolean> {
    const { customer, messageBody, triggerName } = params;
    if (!customer.phone) {
      this.logger.warn(`customer ${customer.id} has no phone number`);
      return false;
    }
    let wamid = `lifecycle_${triggerName}_${Date.now()}`;
    let type: 'text' | 'template' = 'text';
    let sentBody = messageBody;

    if (this.gateway.isConfigured()) {
      const client = this.gateway.client();
      try {
        wamid =
          (await client.sendText({ to: customer.phone, body: messageBody }))
            .wamid || wamid;
      } catch (error) {
        if (
          error instanceof WhatsAppApiError &&
          error.code === ERROR_REENGAGEMENT_REQUIRED
        ) {
          // The 24-hour window is closed: only an approved template can reach the customer.
          const sent = await this.sendTemplate(params, client);
          if (!sent) return false;
          wamid = sent.wamid;
          sentBody = sent.body ?? messageBody;
          type = 'template';
        } else if (
          error instanceof WhatsAppApiError &&
          error.code === ERROR_PROXIMITY_TEST_RECIPIENT
        ) {
          // A development number that is not on Meta's test list: count it as handled, or it loops every tick.
          this.logger.warn(
            `${customer.phone} is not an allowed test number; skipping the live send`,
          );
        } else {
          this.logger.error(
            `WhatsApp send failed for ${customer.phone}: ${String(error)}`,
          );
          return false;
        }
      }
    } else {
      this.logger.log(
        `no WhatsApp credentials; would send to ${customer.phone}: ${messageBody.slice(0, 60)}`,
      );
    }
    await this.record(customer.id, wamid, type, sentBody);
    return true;
  }

  /** The template's id on WhatsApp, with the text the customer read when the studio's own wording went out (BC-101). */
  private async sendTemplate(
    params: DispatchParams,
    client: ReturnType<WhatsAppGateway['client']>,
  ): Promise<{ wamid: string; body: string | null } | null> {
    const { customer, templateName, triggerName, language = 'he' } = params;
    const who = customer.name || customer.phone || '';
    if (!templateName) {
      await this.errors.log(
        'webhook_processing',
        `WhatsApp 24h window closed for ${customer.phone} and no template configured for ${triggerName}.`,
      );
      await this.notify(
        customer.id,
        'שליחת תזכורת נחסמה',
        `חלון 24 שעות סגור עבור ${who} ואין תבנית מוגדרת עבור ${triggerName}.`,
      );
      return null;
    }
    try {
      const values = (params.templateComponents ?? []).flatMap((c) =>
        c.type === 'body' ? c.parameters.flatMap((p) => (p.type === 'text' ? [p.text] : [])) : [],
      );
      const send = await this.wordings.resolve(templateName, language, values);
      const res = await client.sendTemplate({
        to: customer.phone as string,
        templateName: send.name,
        languageCode: language,
        components:
          send.name === templateName
            ? (params.templateComponents ?? [])
            : [{ type: 'body', parameters: send.params.map((text) => ({ type: 'text', text })) }],
      });
      return { wamid: res.wamid || `lifecycle_${triggerName}_${Date.now()}`, body: send.body };
    } catch (error) {
      await this.errors.log(
        'webhook_processing',
        `Lifecycle template send failed for ${customer.phone} (${templateName}): ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.notify(
        customer.id,
        'שליחת תזכורת בוואטסאפ נכשלה',
        `לא ניתן לשלוח תזכורת אוטומטית ללקוח ${who} (חלון 24 שעות נסגר ותבנית נכשלה).`,
      );
      return null;
    }
  }

  private notify(customerId: string, title: string, message: string) {
    return this.notifications
      .create({
        title,
        message,
        type: 'warning',
        link: '/conversations',
        about: { customerId },
      })
      .catch(() => null);
  }

  /** The conversation keeps a copy of what went out; a customer without one gets one waiting for their appointment. */
  private async record(
    customerId: string,
    wamid: string,
    type: 'text' | 'template',
    body: string,
  ): Promise<void> {
    const now = new Date();
    try {
      let conversation = await this.prisma.conversation.findUnique({
        where: { customerId },
      });
      conversation ??= await this.conversations.startForCustomer({
        customerId,
        reason: 'lifecycle_message_to_booked_customer',
        now,
      });
      await this.messages.record({
        conversationId: conversation.id,
        whatsappMessageId: wamid,
        direction: 'outbound',
        senderType: 'ai_bot',
        type,
        body,
        status: 'sent',
        timestamp: now,
        seen: true,
      });
    } catch (error) {
      this.logger.error(`saving the message record failed: ${String(error)}`);
    }
  }
}
