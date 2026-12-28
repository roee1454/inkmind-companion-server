import { Injectable, Logger } from '@nestjs/common';
import { phoneLock } from '../../platform/common/concurrency/keyed-lock.js';
import { normalizePhoneNumber } from '../../platform/common/phone/phone.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import type {
  ParsedInboundMessage,
  WhatsAppInboundEvent,
} from '../../integrations/whatsapp/whatsapp.types.js';
import type { Customer } from '../../generated/prisma/client.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { type MediaColumns, MessagesService } from '../../domain/conversations/messages/messages.service.js';
import { VoiceNotesService } from '../../domain/conversations/messages/voice-notes.service.js';
import { PastChatsService } from '../../domain/conversations/past-chats/past-chats.service.js';
import { CustomerBlacklist } from '../../domain/customers/blacklist/blacklist.service.js';
import { CustomerIntakeService } from '../../domain/customers/intake/intake.service.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { InboundMediaService } from './inbound-media.service.js';
import { MediaRetryQueue } from './media/media-retry.queue.js';
import { AccountChangeService } from './meta-events/account.service.js';
import { DeliveryStatusService } from './meta-events/delivery.service.js';
import { IdentityChangeService } from './meta-events/identity.service.js';
import { windowExpiry } from './meta-events/meta-events.rules.js';
import { PhoneAppEchoService } from './meta-events/phone-app.service.js';
import {
  determineMediaCategory,
  isAlbumAnnouncement,
  extractIntroducedName,
  notificationPreview,
  unixSecondsToDate,
} from './inbound-media.rules.js';

/**
 * Meta wants its 200 within seconds and redelivers otherwise, so a slow download is left to the retry queue (BC-071)
 * instead of holding the webhook (BC-078).
 */
const MEDIA_DOWNLOAD_MS = 8_000;

type InboundMessageEvent = Extract<WhatsAppInboundEvent, { kind: 'message' }>;

/**
 * Turns Meta's webhook events into stored messages and tells the booking engine a customer wrote.
 * Ported from `conversations/server/webhook.ts`.
 */
@Injectable()
export class InboundMessageService {
  private readonly logger = new Logger(InboundMessageService.name);

  constructor(
    private readonly messages: MessagesService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly conversations: ConversationsService,
    private readonly intake: CustomerIntakeService,
    private readonly media: InboundMediaService,
    private readonly mediaRetry: MediaRetryQueue,
    private readonly bus: EventBus,
    private readonly voiceNotes: VoiceNotesService,
    private readonly delivery: DeliveryStatusService,
    private readonly echoes: PhoneAppEchoService,
    private readonly identity: IdentityChangeService,
    private readonly account: AccountChangeService,
    private readonly blacklist: CustomerBlacklist,
    private readonly pastChats: PastChatsService,
  ) {}

  async process(event: WhatsAppInboundEvent): Promise<void> {
    switch (event.kind) {
      case 'status':
        return this.delivery.apply(event);
      case 'echo':
        return this.echoes.record(event);
      case 'identity':
        return this.identity.apply(event);
      case 'account':
        return this.account.report(event);
      case 'message':
        return this.ingest(event);
    }
  }

  private async ingest(event: InboundMessageEvent): Promise<void> {
    // The album's announcement says nothing: its pictures arrive as image messages of their own.
    if (isAlbumAnnouncement(event.message)) return;
    // BC-198: it shows on the message it points at. It opens no reply window, tells nobody and starts no turn (B-94), and
    // one that points at a message we never stored has nowhere to show. Taken back, it carries no emoji.
    if (event.message.type === 'reaction') {
      if (event.message.replyToWamid) await this.messages.setReaction(event.message.replyToWamid, 'customer', event.message.body || null);
      return;
    }

    // A user who hides the number behind a username is known only by a BSUID, and is reached at it (BC-076).
    const phone = event.from ? normalizePhoneNumber(event.from) : null;
    const address = phone ?? event.userId;
    if (!address) return;
    const now = new Date();
    const timestamp = unixSecondsToDate(event.timestamp);
    const windowExpiresAt = windowExpiry(now, timestamp);
    const botOn = (await this.settings.get()).botLevel !== 'off';

    // One customer and one conversation per phone, even when two webhooks for a new number race.
    const { customer, conversation } = await phoneLock.runExclusive(
      address,
      async () => {
        const past = phone ? await this.pastChats.waiting(phone) : null;
        const cust = await this.intake.findOrCreate({
          phone,
          userId: event.userId,
          name: event.senderName,
          savedName: past?.name,
          referral: event.message.referral,
          body: event.message.body,
        });
        const conv = await this.conversations.findOrCreateForCustomer({
          customerId: cust.id,
          now,
          windowExpiresAt,
          // BC-202: the bot knows nothing of what was agreed before, so staff answer someone from the past chats.
          botOn: botOn && !past,
        });
        if (past) await this.pastChats.join(conv.id, past.phone);
        return { customer: cust, conversation: conv };
      },
    );

    // Media is fetched once and kept (Meta's download link is short-lived).
    let media: MediaColumns | null = null;
    let errorDetail: string | undefined;
    if (event.message.media) {
      try {
        media = await withTimeout(this.media.store(event.wamid, event.message.media), MEDIA_DOWNLOAD_MS);
      } catch (error) {
        errorDetail = `Media download failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    const mediaCategory = determineMediaCategory(event.message.type, event.message.body);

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
      platformKind: event.message.platformKind,
      forwarded: event.message.forwarded,
      errorDetail,
      ...media,
      mediaCategory,
    });
    if (!created) return;

    // The player's copy is made off the webhook's path; the app swaps it in when it is ready (BC-070).
    if (message.type === 'audio' && message.mediaKey) void this.voiceNotes.prepare(message.id);

    if (message.mediaKey) {
      await this.media.linkToAppointment(message, customer.id);
    } else if (event.message.media) {
      // BC-071: the file is fetched again later instead of being lost.
      await this.mediaRetry
        .enqueue({ messageId: message.id, wamid: event.wamid, customerId: customer.id, media: event.message.media })
        .catch((error: unknown) => this.logger.error(`could not queue the media retry of ${event.wamid}`, error));
    }

    await this.conversations.setWhatsappWindow(
      conversation.id,
      windowExpiresAt,
    );

    await this.learnName(customer, event.message);

    const senderName = customer.name || address;
    // B-60: a blocked customer's message is kept, and nobody is told.
    if (conversation.control !== 'blocked')
      await this.notifications
        .createWhatsAppMessage({
          sender: senderName,
          preview: notificationPreview(event.message.type, event.message.body),
          conversationId: conversation.id,
        })
        .catch((error) =>
          this.logger.warn(`notification creation failed: ${String(error)}`),
        );

    // BC-102: a customer on the blacklist is back after a day of silence: staff are told who is writing.
    if (conversation.control !== 'blocked')
      await this.blacklist.tellStaffOnReturn(customer, { id: message.id, conversationId: conversation.id, at: timestamp });

    // The engine answers only a conversation it controls (B-61: the old routing no longer flips the status after a day).
    await this.bus.publish('message.received', {
      conversationId: conversation.id,
      customerId: customer.id,
      wamid: event.wamid,
      botShouldAnswer: conversation.control === 'bot',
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

/** Rejects after `ms`; the work itself goes on, and a late result is simply not used. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  work.catch(() => undefined);
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
