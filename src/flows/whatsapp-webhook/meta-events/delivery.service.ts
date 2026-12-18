import { Injectable, Logger } from '@nestjs/common';
import type { WhatsAppInboundEvent } from '../../../integrations/whatsapp/whatsapp.types.js';
import { advancesStatus } from '../../../domain/conversations/messages/status.rules.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { WhatsAppErrorLog } from '../../../domain/whatsapp/whatsapp-error-log.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { deliveryErrorText, failedDeliveryHandoff, failedDeliveryNotice } from './meta-events.rules.js';

type StatusEvent = Extract<WhatsAppInboundEvent, { kind: 'status' }>;

/**
 * Delivery statuses of the messages we sent. Meta reports most failures here, after it accepted the send (the
 * customer has no WhatsApp, the window closed, a template was paused): a failure is shown on the message, staff are
 * told, and a reply of the bot that never arrived hands the conversation to staff (BC-078).
 */
@Injectable()
export class DeliveryStatusService {
  private readonly logger = new Logger(DeliveryStatusService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly notifications: NotificationsService,
    private readonly errors: WhatsAppErrorLog,
    private readonly bus: EventBus,
  ) {}

  async apply(event: StatusEvent): Promise<void> {
    if (!advancesStatus(null, event.status)) return; // deleted / warning: nothing to persist against our status enum
    const first = event.errors[0];
    const failed = event.status === 'failed';
    const errorDetail = failed ? deliveryErrorText(first) : undefined;
    const moved = await this.messages.recordDeliveryStatus(event.wamid, {
      status: event.status as 'sent' | 'delivered' | 'read' | 'failed',
      ...(errorDetail ? { errorDetail } : {}),
    });
    // A repeated `failed` (Meta retries) is acted on once.
    if (!failed || !moved || moved.direction !== 'outbound') return;
    await this.errors.log('webhook_processing', `delivery failed wamid ${event.wamid}: ${errorDetail ?? 'no reason given'}`);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: moved.conversationId },
      select: { control: true, customer: { select: { name: true, phone: true } } },
    });
    if (!conversation || conversation.control === 'blocked') return;
    const byBot = moved.senderType === 'ai_bot';
    // The bot's own reply: the engine takes the conversation from the bot, and its handoff notice tells staff why.
    if (byBot && conversation.control === 'bot') {
      await this.bus.publish('message.delivery-failed', { conversationId: moved.conversationId, messageId: moved.id, explanation: failedDeliveryHandoff(first) });
      return;
    }
    const notice = failedDeliveryNotice({ customer: conversation.customer.name || conversation.customer.phone, byBot, error: first });
    await this.notifications
      .create({ ...notice, type: 'error', link: conversationLink(moved.conversationId) })
      .catch((error: unknown) => this.logger.warn(`failed-delivery notice failed: ${String(error)}`));
  }
}
