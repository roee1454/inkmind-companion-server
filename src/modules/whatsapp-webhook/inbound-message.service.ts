import { Injectable, Logger } from '@nestjs/common';
import { phoneLock } from '../../common/concurrency/keyed-lock.js';
import { normalizePhoneNumber } from '../../common/phone/phone.js';
import type { Conversation, Customer } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { WhatsAppInboundEvent } from '../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { staffTakesOver } from '../conversation-state/conversation-handoff.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { MessagesService } from '../conversations/messages.service.js';
import { hasStaffActionButtons } from '../conversations/staff-attention.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { InboundCustomerService } from './inbound-customer.service.js';
import { InboundMediaService } from './inbound-media.service.js';
import { InboundRoutingService } from './inbound-routing.service.js';
import { InboundTurnScheduling } from './inbound-turn-scheduling.service.js';
import {
  determineMediaCategory,
  notificationPreview,
  STATUS_RANK,
  unixSecondsToDate,
} from './inbound-media.rules.js';

type InboundMessageEvent = Extract<WhatsAppInboundEvent, { kind: 'message' }>;
type StatusEvent = Extract<WhatsAppInboundEvent, { kind: 'status' }>;

/**
 * Turns Meta's webhook events into stored messages and, when the bot should answer, a scheduled turn. A
 * failure before the message is stored fails the event, so Meta redelivers it; once it is stored, a
 * redelivery changes nothing and the steps after it are best effort.
 */
@Injectable()
export class InboundMessageService {
  private readonly logger = new Logger(InboundMessageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly customers: InboundCustomerService,
    private readonly media: InboundMediaService,
    private readonly routing: InboundRoutingService,
    private readonly turns: InboundTurnScheduling,
    private readonly machine: ConversationStateService,
    private readonly settings: SettingsService,
    private readonly activeAppointments: ActiveAppointmentService,
    private readonly notifications: NotificationsService,
  ) {}

  async process(event: WhatsAppInboundEvent): Promise<void> {
    if (event.kind === 'status') return this.applyStatusUpdate(event);
    return this.ingest(event);
  }

  private async ingest(event: InboundMessageEvent): Promise<void> {
    // Reactions (a 👍 or an emoji removed) never trigger a bot turn.
    if (event.message.type === 'reaction') return;
    if (await this.messages.exists(event.wamid)) return;

    const phone = normalizePhoneNumber(event.from);
    const now = new Date();
    const aiEnabled = (await this.settings.get()).aiEnabled;

    // One customer and one conversation per phone, even when two webhooks for a new number race.
    const { customer, conversation } = await phoneLock.runExclusive(
      phone,
      async () => {
        const customer = await this.customers.findOrCreate(
          phone,
          event.senderName,
          event.message,
        );
        const started = await this.machine.startConversation(customer.id, {
          state: 'NEW',
          status: aiEnabled ? 'bot_active' : 'staff_handling',
          actor: 'customer',
          reason: 'first_message',
        });
        const upcoming = await this.activeAppointments.forBot(customer.id);
        const conversation = await this.routing.route(started, {
          hasUpcomingAppointment: Boolean(upcoming),
          aiEnabled,
          now,
        });
        return { customer, conversation };
      },
    );

    const { mediaKey, errorDetail } = await this.media.store(
      event.wamid,
      event.message.media,
    );
    const mediaCategory = determineMediaCategory(
      event.message.type,
      conversation.state,
      event.message.body,
    );
    // The unique WhatsApp id is the dedup guard when two deliveries of one event overlap.
    const { message, created } = await this.messages.record({
      conversationId: conversation.id,
      whatsappMessageId: event.wamid,
      direction: 'inbound',
      senderType: 'customer',
      type: event.message.type,
      body: event.message.body,
      status: 'delivered',
      timestamp: unixSecondsToDate(event.timestamp),
      replyToWamid: event.message.replyToWamid,
      errorDetail,
      mediaKey,
      mediaCategory,
    });
    if (!created) return;

    if (message.mediaKey)
      await this.bestEffort('linking the media', () =>
        this.media.link(message.id, customer.id, conversation, mediaCategory),
      );
    await this.bestEffort('learning the name', () =>
      this.customers.learnName(customer, event.message),
    );
    await this.bestEffort('the notification', () =>
      this.notifications.createWhatsAppMessage({
        sender: customer.name || phone,
        preview: notificationPreview(event.message.type, event.message.body),
        conversationId: conversation.id,
      }),
    );
    await this.bestEffort('handing over to the bot', () =>
      this.handOver(conversation, customer, event.wamid),
    );
  }

  /** Only a bot-driven conversation gets a turn, so the bot never answers after a staff handoff. */
  private async handOver(
    conversation: Conversation,
    customer: Customer,
    wamid: string,
  ): Promise<void> {
    const needsStaff = hasStaffActionButtons(conversation);
    if (needsStaff && conversation.status === 'bot_active')
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: staffTakesOver(),
      });
    else if (conversation.status === 'bot_active')
      await this.turns.schedule(conversation, customer, wamid);
  }

  /** The message is stored: a step after it that fails is logged, and never makes Meta resend the message. */
  private async bestEffort(
    what: string,
    step: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await step();
    } catch (error) {
      this.logger.warn(`${what} failed: ${String(error)}`);
    }
  }

  private async applyStatusUpdate(event: StatusEvent): Promise<void> {
    const rank = STATUS_RANK[event.status];
    if (!rank) return; // deleted / warning: nothing to persist against our status enum
    const message = await this.prisma.message.findUnique({
      where: { whatsappMessageId: event.wamid },
    });
    if (!message) return; // a message we never stored (sent before this system existed)
    if (rank < (STATUS_RANK[message.status ?? ''] ?? 0)) return; // out of order: keep the more advanced status

    const first = event.errors[0];
    await this.prisma.message.update({
      where: { id: message.id },
      data: {
        status: event.status as 'sent' | 'delivered' | 'read' | 'failed',
        ...(event.status === 'failed' && first
          ? {
              errorDetail: [
                first.code,
                first.title,
                first.message ?? first.error_data?.details,
              ]
                .filter(Boolean)
                .join(' — '),
            }
          : {}),
      },
    });
  }
}
