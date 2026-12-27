import { Injectable } from '@nestjs/common';
import type { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { isStaffNote } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';

/** WhatsApp takes no reaction to a message older than this (Graph error 131009). */
const REACTABLE_MS = 30 * 24 * 60 * 60 * 1000;
const WINDOW_CLOSED = 'עברו 24 שעות מההודעה האחרונה של הלקוח, ואי אפשר להגיב עד שהלקוח יכתוב שוב.';

/** An emoji on one message, sent to the customer (BC-198). It answers nothing, so the bot keeps the conversation. */
@Injectable()
export class ReactionService {
  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly messages: MessagesService,
    private readonly conversations: ConversationsService,
  ) {}

  /** Null takes the studio's reaction back. */
  async react(messageId: string, emoji: string | null): Promise<MessageDto> {
    const message = await this.messages.find(messageId);
    if (!message) throw domainError('message_not_found');
    if (message.studioReaction === emoji) return this.conversations.toMessageDto(message);
    // The customer never got a failed message or a note to the bot, so there is nothing of theirs to react to.
    if (message.type === 'reaction' || message.status === 'failed' || isStaffNote(message.whatsappMessageId))
      throw domainError('message_not_reactable');
    if (message.timestamp.getTime() < Date.now() - REACTABLE_MS)
      throw domainError('message_not_reactable', 'אפשר להגיב רק להודעות מ-30 הימים האחרונים.');
    const conversation = await this.messenger.load(message.conversationId);
    this.messenger.assertWindowOpen(conversation, WINDOW_CLOSED);
    const to = this.messenger.phoneOf(conversation);
    const client = this.gateway.client();
    try {
      await client.sendReaction({ to, messageId: message.whatsappMessageId, emoji: emoji ?? '' });
    } catch (error) {
      throw this.messenger.failure(error, WINDOW_CLOSED, 'שליחת התגובה נכשלה');
    }
    const reacted = await this.messages.setReaction(message.whatsappMessageId, 'studio', emoji);
    return this.conversations.toMessageDto(reacted ?? message);
  }
}
