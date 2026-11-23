import { Injectable, Logger } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import type { Customer } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { TemplateComponent } from '../../integrations/whatsapp/whatsapp.client.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';
import { windowOpen } from '../conversations/whatsapp-window.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { WhatsAppErrorLog } from '../whatsapp/whatsapp-error-log.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';

export interface DispatchParams {
  customer: Pick<Customer, 'id' | 'name' | 'phone'>;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
}

const SENDER = { senderType: 'ai_bot' } as const;

/** A customer who has not written to us has no conversation; the template that reaches them opens one waiting for their appointment. */
const START_AS_BOOKED = {
  state: 'AWAITING_APPOINTMENT',
  actor: 'system',
  reason: 'lifecycle_message_to_booked_customer',
} as const;

function errorCode(error: unknown): string | undefined {
  return error instanceof HttpException
    ? (error.getResponse() as { code?: string }).code
    : undefined;
}

/** Sends one automatic message to a customer and records it in their conversation. */
@Injectable()
export class LifecycleMessageDispatcher {
  private readonly logger = new Logger(LifecycleMessageDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messaging: CustomerMessaging,
    private readonly notifications: NotificationsService,
    private readonly errors: WhatsAppErrorLog,
  ) {}

  /** True when the message went out or needs no retry; false when it should be retried. Nothing is recorded unless it was sent. */
  async dispatch(params: DispatchParams): Promise<boolean> {
    const { customer, messageBody } = params;
    if (!customer.phone) {
      this.logger.warn(`customer ${customer.id} has no phone number`);
      return false;
    }
    if (!this.gateway.isConfigured()) {
      this.logger.log(
        `no WhatsApp credentials; would send to ${customer.phone}: ${messageBody.slice(0, 60)}`,
      );
      return true;
    }
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });
    if (!conversation || !windowOpen(conversation))
      return this.sendTemplate(params);
    try {
      await this.messaging.send(
        { conversationId: conversation.id },
        { type: 'text', body: messageBody },
        SENDER,
      );
      return true;
    } catch (error) {
      const code = errorCode(error);
      if (code === 'whatsapp_window_closed') return this.sendTemplate(params);
      if (code === 'whatsapp_recipient_not_allowed') {
        // A development number that is not on Meta's test list: count it as handled, or it loops every tick.
        this.logger.warn(
          `${customer.phone} is not an allowed test number; skipping the live send`,
        );
        return true;
      }
      this.logger.error(
        `WhatsApp send failed for ${customer.phone}: ${String(error)}`,
      );
      return false;
    }
  }

  /** Once the 24-hour window is closed only an approved template can reach the customer. */
  private async sendTemplate(params: DispatchParams): Promise<boolean> {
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
      return false;
    }
    try {
      await this.messaging.send(
        { customerId: customer.id, startAs: START_AS_BOOKED },
        {
          type: 'template',
          name: templateName,
          languageCode: 'he',
          components: params.templateComponents ?? [],
          renderedBody: params.messageBody,
        },
        SENDER,
      );
      return true;
    } catch (error) {
      await this.errors.log(
        'webhook_processing',
        `Lifecycle template send failed for ${customer.phone} (${templateName}): ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.notify(
        'שליחת תזכורת בוואטסאפ נכשלה',
        `לא ניתן לשלוח תזכורת אוטומטית ללקוח ${who} (חלון 24 שעות נסגר ותבנית נכשלה).`,
      );
      return false;
    }
  }

  private notify(title: string, message: string) {
    return this.notifications
      .create({ title, message, type: 'warning', link: '/conversations' })
      .catch(() => null);
  }
}
