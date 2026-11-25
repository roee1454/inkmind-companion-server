import { Injectable, Logger } from '@nestjs/common';
import { phoneLock } from '../../platform/common/concurrency/keyed-lock.js';
import { normalizePhoneNumber } from '../../platform/common/phone/phone.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import type {
  ParsedInboundMessage,
  WhatsAppInboundEvent,
} from '../../integrations/whatsapp/whatsapp.types.js';
import type { Customer } from '../../generated/prisma/client.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { advancesStatus } from '../../domain/conversations/messages/status.rules.js';
import { MessagesService } from '../../domain/conversations/messages/messages.service.js';
import { hasStaffActionButtons } from '../../domain/conversations/staff-attention/staff-attention.rules.js';
import { CustomerIntakeService } from '../../domain/customers/customer-intake.service.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { InboundMediaService } from './inbound-media.service.js';
import { InboundRoutingService } from './inbound-routing.service.js';
import {
  determineMediaCategory,
  extractIntroducedName,
  notificationPreview,
  unixSecondsToDate,
} from './inbound-media.rules.js';

const WINDOW_MS = 24 * 60 * 60 * 1000;

type InboundMessageEvent = Extract<WhatsAppInboundEvent, { kind: 'message' }>;
type StatusEvent = Extract<WhatsAppInboundEvent, { kind: 'status' }>;

/**
 * Turns Meta's webhook events into stored messages and, when the bot should answer, a scheduled turn.
 * Ported from `conversations/server/webhook.ts`.
 */
@Injectable()
export class InboundMessageService {
  private readonly logger = new Logger(InboundMessageService.name);

  constructor(
    private readonly messages: MessagesService,
    private readonly routing: InboundRoutingService,
    private readonly settings: SettingsService,
    private readonly activeAppointments: ActiveAppointmentService,
    private readonly notifications: NotificationsService,
    private readonly conversations: ConversationsService,
    private readonly intake: CustomerIntakeService,
    private readonly media: InboundMediaService,
    private readonly bus: EventBus,
  ) {}

  async process(event: WhatsAppInboundEvent): Promise<void> {
    if (event.kind === 'status') return this.applyStatusUpdate(event);
    return this.ingest(event);
  }

  private async ingest(event: InboundMessageEvent): Promise<void> {
    // Reactions (a 👍 or an emoji removed) never trigger a bot turn.
    if (event.message.type === 'reaction') return;

    const phone = normalizePhoneNumber(event.from);
    const now = new Date();
    const windowExpiresAt = new Date(now.getTime() + WINDOW_MS);
    const aiEnabled = (await this.settings.get()).aiEnabled;

    // One customer and one conversation per phone, even when two webhooks for a new number race.
    const { customer, conversation } = await phoneLock.runExclusive(
      phone,
      async () => {
        const cust = await this.intake.findOrCreate({
          phone,
          name: event.senderName,
          referral: event.message.referral,
          body: event.message.body,
        });
        const conv = await this.conversations.findOrCreateForCustomer({
          customerId: cust.id,
          now,
          windowExpiresAt,
          aiEnabled,
        });
        const active = await this.activeAppointments
          .forBot(cust.id)
          .catch(() => null);
        await this.routing.route(conv, {
          hasUpcomingAppointment: Boolean(active),
          aiEnabled,
          now,
        });
        return { customer: cust, conversation: conv };
      },
    );

    // Media is fetched once and kept (Meta's download link is short-lived).
    let mediaKey: string | null = null;
    let errorDetail: string | undefined;
    if (event.message.media) {
      try {
        mediaKey = await this.media.store(event.wamid, event.message.media);
      } catch (error) {
        errorDetail = `Media download failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    const mediaCategory = determineMediaCategory(
      event.message.type,
      conversation.state,
      event.message.body,
    );
    const timestamp = unixSecondsToDate(event.timestamp);

    // The unique WhatsApp id is the dedup guard: a redelivered event is stored once and ignored after.
    const { message, created } = await this.messages.record({
      conversationId: conversation.id,
      whatsappMessageId: event.wamid,
      direction: 'inbound',
      senderType: 'customer',
      type: event.message.type,
      body: event.message.body,
      status: 'delivered',
      timestamp,
      replyToWamid: event.message.replyToWamid,
      errorDetail,
      mediaKey,
      mediaCategory,
    });
    if (!created) return;

    if (message.mediaKey) {
      await this.media.linkToAppointment(
        message.id,
        customer.id,
        conversation,
        mediaCategory,
      );
    }

    await this.conversations.setWhatsappWindow(
      conversation.id,
      windowExpiresAt,
    );

    await this.learnName(customer, event.message);

    const senderName = customer.name || normalizePhoneNumber(event.from);
    await this.notifications
      .createWhatsAppMessage({
        sender: senderName,
        preview: notificationPreview(event.message.type, event.message.body),
        conversationId: conversation.id,
      })
      .catch((error) =>
        this.logger.warn(`notification creation failed: ${String(error)}`),
      );

    const needsStaff = hasStaffActionButtons(conversation);
    if (needsStaff && conversation.status === 'bot_active') {
      await this.conversations
        .handOffToStaff(conversation.id)
        .catch(() => null);
      conversation.status = 'staff_handling';
    }

    // Only a bot-driven conversation gets a turn, so the bot never answers after a staff handoff.
    await this.bus.publish('message.received', {
      conversationId: conversation.id,
      customerId: customer.id,
      wamid: event.wamid,
      botShouldAnswer: conversation.status === 'bot_active' && !needsStaff,
    });
  }

  private async applyStatusUpdate(event: StatusEvent): Promise<void> {
    if (!advancesStatus(null, event.status)) return; // deleted / warning: nothing to persist against our status enum
    const first = event.errors[0];
    await this.messages.recordDeliveryStatus(event.wamid, {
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
    });
  }

  /** A name the customer introduced themselves with, when we do not know one yet and it is not a staff member's. */
  private async learnName(
    customer: Customer,
    message: ParsedInboundMessage,
  ): Promise<void> {
    if (customer.name?.trim()) return;
    if (message.type !== 'text' && message.type !== 'audio') return;
    const introduced = message.body
      ? extractIntroducedName(message.body)
      : null;
    if (!introduced) return;
    const learned = await this.intake.learnName(customer, introduced);
    if (learned) customer.name = learned;
  }
}
