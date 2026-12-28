import { Injectable } from '@nestjs/common';
import type { WhatsAppInboundEvent } from '../../../integrations/whatsapp/whatsapp.types.js';
import { isWhatsAppUserId } from '../../../integrations/whatsapp/whatsapp.client.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { PastChatsService } from '../../../domain/conversations/past-chats/past-chats.service.js';
import { CustomerIntakeService } from '../../../domain/customers/intake/intake.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { phoneLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { normalizePhoneNumber } from '../../../platform/common/phone/phone.js';
import { unixSecondsToDate } from '../inbound-media.rules.js';
import { echoBody } from './meta-events.rules.js';

type EchoEvent = Extract<WhatsAppInboundEvent, { kind: 'echo' }>;

/**
 * Coexistence: the studio wrote to a customer from the WhatsApp Business app on the same number. The message is kept in
 * the conversation as staff's, and staff answer from then on, exactly as if it had been sent from this app, so the bot
 * never talks over it (BC-078).
 */
@Injectable()
export class PhoneAppEchoService {
  constructor(
    private readonly intake: CustomerIntakeService,
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
    private readonly settings: SettingsService,
    private readonly pastChats: PastChatsService,
  ) {}

  async record(event: EchoEvent): Promise<void> {
    // BC-198: a reaction from the phone is no message, and as from this app it leaves the conversation with the bot.
    if (event.type === 'reaction') {
      if (event.reactsToWamid) await this.messages.setReaction(event.reactsToWamid, 'studio', event.body || null);
      return;
    }
    const userId = isWhatsAppUserId(event.to) ? event.to : null;
    const phone = userId ? null : normalizePhoneNumber(event.to);
    const now = new Date();
    const botOn = (await this.settings.get()).botLevel !== 'off';
    const conversation = await phoneLock.runExclusive(phone ?? userId!, async () => {
      const past = phone ? await this.pastChats.waiting(phone) : null;
      const customer = await this.intake.findOrCreate({ phone, userId, name: past?.profileName ?? null, savedName: past?.name, referral: undefined, body: undefined });
      // Writing first from the phone opens no reply window: only the customer's message does.
      const conversation = await this.conversations.findOrCreateForCustomer({ customerId: customer.id, now, windowExpiresAt: now, botOn });
      if (past) await this.pastChats.join(conversation.id, past.phone);
      return conversation;
    });
    const { created } = await this.messages.record({
      conversationId: conversation.id,
      whatsappMessageId: event.wamid,
      direction: 'outbound',
      senderType: 'staff',
      type: 'text',
      body: echoBody(event.type, event.body),
      status: 'sent',
      seen: true,
      timestamp: unixSecondsToDate(event.timestamp),
    });
    if (!created || conversation.control === 'blocked') return;
    await this.conversations.handOffToStaff(conversation.id, 'wrote');
  }
}
