import { Injectable, Logger } from '@nestjs/common';
import type { Customer } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { recordTransition } from '../../platform/history/history.js';
import {
  ERROR_PROXIMITY_TEST_RECIPIENT,
  ERROR_REENGAGEMENT_REQUIRED,
  WhatsAppApiError,
  type TemplateComponent,
} from '../../integrations/whatsapp/whatsapp.client.js';
import { MessagesService } from '../../domain/conversations/messages.service.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { WhatsAppErrorLog } from '../../domain/whatsapp/whatsapp-error-log.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';

export interface DispatchParams {
  customer: Pick<Customer, 'id' | 'name' | 'phone'>;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
}

/** Sends one automatic message to a customer and records it in their conversation. */
@Injectable()
export class LifecycleMessageDispatcher {
  private readonly logger = new Logger(LifecycleMessageDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
    private readonly notifications: NotificationsService,
    private readonly errors: WhatsAppErrorLog,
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
          wamid = sent;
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
    await this.record(customer.id, wamid, type, messageBody);
    return true;
  }

  private async sendTemplate(
    params: DispatchParams,
    client: ReturnType<WhatsAppGateway['client']>,
  ): Promise<string | null> {
    const { customer, templateName, triggerName } = params;
    const who = customer.name || customer.phone || '';
    if (!templateName) {
      await this.errors.log(
        'webhook_processing',
        `WhatsApp 24h window closed for ${customer.phone} and no template configured for ${triggerName}.`,
      );
      await this.notify(
        'שליחת תזכורת נחסמה',
        `חלון 24 שעות סגור עבור ${who} ואין תבנית מוגדרת עבור ${triggerName}.`,
      );
      return null;
    }
    try {
      const res = await client.sendTemplate({
        to: customer.phone as string,
        templateName,
        languageCode: 'he',
        components: params.templateComponents ?? [],
      });
      return res.wamid || `lifecycle_${triggerName}_${Date.now()}`;
    } catch (error) {
      await this.errors.log(
        'webhook_processing',
        `Lifecycle template send failed for ${customer.phone} (${templateName}): ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.notify(
        'שליחת תזכורת בוואטסאפ נכשלה',
        `לא ניתן לשלוח תזכורת אוטומטית ללקוח ${who} (חלון 24 שעות נסגר ותבנית נכשלה).`,
      );
      return null;
    }
  }

  private notify(title: string, message: string) {
    return this.notifications
      .create({ title, message, type: 'warning', link: '/conversations' })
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
      if (!conversation) {
        conversation = await this.prisma.$transaction(async (tx) => {
          const created = await tx.conversation.create({
            data: {
              customerId,
              state: 'AWAITING_APPOINTMENT',
              lastMessageAt: now,
            },
          });
          await recordTransition(tx, {
            entity: 'conversations',
            entityId: created.id,
            from: null,
            to: 'AWAITING_APPOINTMENT',
            actor: 'system',
            reason: 'lifecycle_message_to_booked_customer',
          });
          return created;
        });
      }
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
