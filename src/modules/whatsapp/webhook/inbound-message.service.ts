import { Injectable, Logger } from '@nestjs/common';
import { phoneLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { normalizePhoneNumber } from '../../../platform/common/phone/phone.js';
import { sanitizeClientName } from '../../../platform/common/text/sanitization.js';
import type {
  Conversation,
  Customer,
} from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import type {
  InboundMedia,
  ParsedInboundMessage,
  WhatsAppInboundEvent,
} from '../../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../../appointments/active-appointment.service.js';
import { INBOUND_MESSAGE_DEBOUNCE_MS } from '../../conversation-turns/turn-timing.js';
import { BotTurnRunner } from '../../conversation-turns/bot-turn-runner.js';
import { BotTurnScheduler } from '../../conversation-turns/bot-turn.scheduler.js';
import { ConversationTurnQueue } from '../../conversation-turns/conversation-turn.queue.js';
import { MessagesService } from '../../conversations/messages.service.js';
import { hasStaffActionButtons } from '../../conversations/staff-attention.rules.js';
import { detectCustomerSource } from '../../customers/attribution.rules.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { WhatsAppGateway } from '../whatsapp.gateway.js';
import { InboundRoutingService } from './inbound-routing.service.js';
import {
  determineMediaCategory,
  extensionFor,
  extractIntroducedName,
  notificationPreview,
  STATUS_RANK,
  unixSecondsToDate,
} from './inbound-media.rules.js';

const WINDOW_MS = 24 * 60 * 60 * 1000;

type InboundMessageEvent = Extract<WhatsAppInboundEvent, { kind: 'message' }>;
type StatusEvent = Extract<WhatsAppInboundEvent, { kind: 'status' }>;

/** Where a stored media file is served (a stable, authenticated link; the file itself sits in private storage). */
export const messageMediaPath = (messageId: string) =>
  `/v1/messages/${messageId}/media`;

/**
 * Turns Meta's webhook events into stored messages and, when the bot should answer, a scheduled turn.
 * Ported from `conversations/server/webhook.ts`.
 */
@Injectable()
export class InboundMessageService {
  private readonly logger = new Logger(InboundMessageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessagesService,
    private readonly routing: InboundRoutingService,
    private readonly settings: SettingsService,
    private readonly activeAppointments: ActiveAppointmentService,
    private readonly notifications: NotificationsService,
    private readonly gateway: WhatsAppGateway,
    private readonly storage: ObjectStorage,
    private readonly scheduler: BotTurnScheduler,
    private readonly queue: ConversationTurnQueue,
    private readonly runner: BotTurnRunner,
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
        const cust = await this.findOrCreateCustomer(
          phone,
          event.senderName,
          event.message,
        );
        const conv = await this.findOrCreateConversation(
          cust.id,
          now,
          windowExpiresAt,
          aiEnabled,
        );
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
        mediaKey = await this.storeMedia(event.wamid, event.message.media);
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
      await this.linkMediaToAppointment(
        message.id,
        customer.id,
        conversation,
        mediaCategory,
      );
    }

    await this.prisma.conversation.update({
      where: { id: conversation.id },
      data: { whatsappWindowExpiresAt: windowExpiresAt },
    });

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
      await this.prisma.conversation
        .update({
          where: { id: conversation.id },
          data: { status: 'staff_handling' },
        })
        .catch(() => null);
      conversation.status = 'staff_handling';
    }

    // Only a bot-driven conversation gets a turn, so the bot never answers after a staff handoff.
    if (conversation.status === 'bot_active' && !needsStaff) {
      this.runner.abort(conversation.id);
      await this.scheduleTurn(conversation, customer, event.wamid);
    }
  }

  /**
   * Waits for the customer to finish writing: every new message restarts the timer. While waiting, the
   * app shows "waiting for more messages" (`botTurnPhase = cooldown`).
   */
  private async scheduleTurn(
    conversation: Conversation,
    customer: Customer,
    wamid: string,
  ): Promise<void> {
    const runTurn = async () => {
      try {
        // The one moment the customer sees "typing": the bot is genuinely about to answer.
        if (this.gateway.isConfigured()) {
          await this.gateway
            .client()
            .sendTypingIndicator(wamid)
            .catch((error) =>
              this.logger.warn(`typing indicator failed: ${String(error)}`),
            );
        }
        await this.setPhase(conversation.id, 'typing');
        await this.queue.enqueueTurn({
          conversationId: conversation.id,
          customerId: customer.id,
        });
      } catch (error) {
        this.logger.error('failed to enqueue conversation turn', error);
      }
    };
    this.scheduler.schedule(
      conversation.id,
      INBOUND_MESSAGE_DEBOUNCE_MS,
      () => void runTurn(),
    );
    await this.setPhase(conversation.id, 'cooldown');
  }

  private setPhase(id: string, botTurnPhase: 'cooldown' | 'typing') {
    return this.prisma.conversation
      .update({ where: { id }, data: { botTurnPhase } })
      .catch(() => null);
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

  private async storeMedia(
    wamid: string,
    media: InboundMedia,
  ): Promise<string> {
    const client = this.gateway.client();
    const { url, mimeType } = await client.getMediaUrl(media.mediaId);
    const blob = await client.downloadMedia(url);
    const mime = media.mimeType ?? mimeType ?? 'application/octet-stream';
    const filename = media.filename ?? `${media.mediaId}${extensionFor(mime)}`;
    const key = `messages/${wamid}/${filename}`;
    await this.storage.put(key, Buffer.from(await blob.arrayBuffer()), mime);
    return key;
  }

  /** Files the media under the customer's current appointment: receipt, health declaration or inspiration image. */
  private async linkMediaToAppointment(
    messageId: string,
    customerId: string,
    conversation: Conversation,
    category: 'inspiration' | 'verification' | null,
  ): Promise<void> {
    const appointment = await this.activeAppointments
      .forBot(customerId)
      .catch(() => null);
    if (!appointment) return;
    const url = messageMediaPath(messageId);
    await this.prisma.message
      .update({
        where: { id: messageId },
        data: { appointmentId: appointment.id },
      })
      .catch(() => null);

    try {
      if (category === 'verification') {
        await this.prisma.appointment.update({
          where: { id: appointment.id },
          data: { paymentReceiptUrl: url },
        });
      } else if (conversation.state === 'AWAIT_HEALTH_NOTICE') {
        const now = new Date();
        await this.prisma.appointment.update({
          where: { id: appointment.id },
          data: { healthDeclarationUrl: url },
        });
        await this.prisma.customer.update({
          where: { id: customerId },
          data: {
            healthDeclarationUrl: url,
            healthDeclarationSigned: true,
            healthDeclarationDate: now,
          },
        });
      } else {
        const current = Array.isArray(appointment.referenceImages)
          ? (appointment.referenceImages as string[])
          : [];
        if (!current.includes(url)) {
          await this.prisma.appointment.update({
            where: { id: appointment.id },
            data: { referenceImages: [...current, url] },
          });
        }
      }
    } catch (error) {
      this.logger.warn(`failed to link media to appointment: ${String(error)}`);
    }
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
    const candidate = introduced ? sanitizeClientName(introduced) : null;
    if (!candidate) return;
    const lower = candidate.toLowerCase();
    const staff = await this.prisma.staff
      .findMany({ select: { name: true } })
      .catch(() => []);
    const isStaffName = staff.some((s) => {
      const name = s.name.toLowerCase();
      return name && (name.includes(lower) || lower.includes(name));
    });
    if (isStaffName) return;
    await this.prisma.customer
      .update({ where: { id: customer.id }, data: { name: candidate } })
      .catch(() => null);
    customer.name = candidate;
  }

  private async findOrCreateCustomer(
    phone: string,
    name: string | null,
    parsed: ParsedInboundMessage,
  ): Promise<Customer> {
    const cleanName = sanitizeClientName(name);
    const { source } = detectCustomerSource({
      referral: parsed.referral,
      text: { body: parsed.body },
    });
    const existing = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (existing) {
      const data: { name?: string; source?: string } = {};
      if (cleanName && !existing.name?.trim()) data.name = cleanName;
      // Fill the source only while it is unassigned or generic.
      if (
        source !== 'unknown' &&
        (!existing.source ||
          existing.source === 'unknown' ||
          existing.source === 'whatsapp')
      ) {
        data.source = source;
      }
      if (Object.keys(data).length === 0) return existing;
      return this.prisma.customer
        .update({ where: { id: existing.id }, data })
        .catch(() => existing);
    }
    try {
      return await this.prisma.customer.create({
        data: { name: cleanName ?? '', phone, whatsappChatId: phone, source },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.customer.findUniqueOrThrow({ where: { phone } });
    }
  }

  private async findOrCreateConversation(
    customerId: string,
    now: Date,
    windowExpiresAt: Date,
    aiEnabled: boolean,
  ): Promise<Conversation> {
    const existing = await this.prisma.conversation.findUnique({
      where: { customerId },
    });
    if (existing) return existing;
    try {
      return await this.prisma.conversation.create({
        data: {
          customerId,
          status: aiEnabled ? 'bot_active' : 'staff_handling',
          state: 'NEW',
          lastMessageAt: now,
          whatsappWindowExpiresAt: windowExpiresAt,
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.conversation.findUniqueOrThrow({
        where: { customerId },
      });
    }
  }
}
