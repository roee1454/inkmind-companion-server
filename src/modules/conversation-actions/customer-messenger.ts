import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type {
  Conversation,
  Customer,
  Message,
} from '../../generated/prisma/client.js';
import type { MessageType, SenderType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  ERROR_REENGAGEMENT_REQUIRED,
  WhatsAppApiError,
} from '../../integrations/whatsapp/whatsapp.client.js';
import { MessagesService } from '../../domain/conversations/messages.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';

export type ConversationWithCustomer = Conversation & { customer: Customer };

/** Sends to the customer on WhatsApp and stores what was sent: the one place staff actions do both. */
@Injectable()
export class CustomerMessenger {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
  ) {}

  async load(conversationId: string): Promise<ConversationWithCustomer> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { customer: true },
    });
    if (!conversation)
      throw domainError(404, 'conversation_not_found', 'השיחה לא נמצאה.');
    return conversation;
  }

  /** The customer's phone, or 409: a conversation always has one unless the data is broken. */
  phoneOf(conversation: ConversationWithCustomer): string {
    if (!conversation.customer.phone)
      throw domainError(
        409,
        'conversation_without_phone',
        'לשיחה אין לקוח עם מספר טלפון תקין.',
      );
    return conversation.customer.phone;
  }

  /**
   * Fails with a clear Hebrew explanation instead of the raw Graph error 131047 the send would produce
   * once WhatsApp's 24-hour free-reply window has closed (HITL-4).
   */
  assertWindowOpen(conversation: Conversation, message: string): void {
    const expires = conversation.whatsappWindowExpiresAt;
    if (expires && expires.getTime() < Date.now())
      throw domainError(409, 'whatsapp_window_closed', message);
  }

  /** The WhatsApp error as a domain error: a closed window and a failed send read differently. */
  failure(error: unknown, windowMessage: string, failedPrefix: string) {
    if (
      error instanceof WhatsAppApiError &&
      error.code === ERROR_REENGAGEMENT_REQUIRED
    )
      return domainError(409, 'whatsapp_window_closed', windowMessage);
    return domainError(
      502,
      'whatsapp_send_failed',
      error instanceof WhatsAppApiError
        ? `${failedPrefix}: ${error.message}`
        : `${failedPrefix}.`,
    );
  }

  /** Sends plain text and stores it. Throws the mapped failure when WhatsApp refuses. */
  async sendText(
    conversation: ConversationWithCustomer,
    body: string,
    options: {
      senderType: SenderType;
      senderStaffId?: string;
      failedPrefix?: string;
      windowMessage?: string;
      replyToWamid?: string;
    },
  ): Promise<Message> {
    const to = this.phoneOf(conversation);
    const client = this.gateway.client();
    let wamid: string;
    try {
      ({ wamid } = await client.sendText({
        to,
        body,
        replyToWamid: options.replyToWamid,
      }));
    } catch (error) {
      throw this.failure(
        error,
        options.windowMessage ??
          'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח.',
        options.failedPrefix ?? 'שליחת ההודעה נכשלה',
      );
    }
    return this.store(conversation.id, wamid, body, 'text', options);
  }

  async store(
    conversationId: string,
    wamid: string,
    body: string,
    type: MessageType,
    options: {
      senderType: SenderType;
      senderStaffId?: string;
      replyToWamid?: string;
    },
    mediaKey?: string,
  ): Promise<Message> {
    const { message } = await this.messages.record({
      conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: options.senderType,
      senderStaffId: options.senderStaffId,
      type,
      body,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
      replyToWamid: options.replyToWamid,
      mediaKey,
    });
    return message;
  }
}
