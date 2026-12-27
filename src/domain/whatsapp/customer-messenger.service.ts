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
import { type MediaColumns, MessagesService } from '../conversations/messages/messages.service.js';
import { templateParam } from './customer-text.rules.js';
import { TEMPLATE_CATALOG } from './templates/catalog.rules.js';
import { TemplateWordings } from './templates/wordings.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.service.js';

export type ConversationWithCustomer = Conversation & { customer: Customer };

/** Sends to the customer on WhatsApp and stores what was sent: the one place staff actions do both. */
@Injectable()
export class CustomerMessenger {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
    private readonly wordings: TemplateWordings,
  ) {}

  async load(conversationId: string): Promise<ConversationWithCustomer> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { customer: true },
    });
    if (!conversation) throw domainError('conversation_not_found');
    return conversation;
  }

  /** The customer's phone, or 409: a conversation always has one unless the data is broken. */
  phoneOf(conversation: ConversationWithCustomer): string {
    if (!conversation.customer.phone)
      throw domainError(
        'conversation_without_phone',
        'לשיחה אין לקוח עם מספר טלפון תקין.',
      );
    return conversation.customer.phone;
  }

  /**
   * Fails with a clear Hebrew explanation instead of the raw Graph error 131047 the send would produce
   * once WhatsApp's 24-hour free-reply window has closed.
   */
  assertWindowOpen(conversation: Conversation, message: string): void {
    const expires = conversation.whatsappWindowExpiresAt;
    if (expires && expires.getTime() < Date.now())
      throw domainError('whatsapp_window_closed', message);
  }

  /** The WhatsApp error as a domain error: a closed window and a failed send read differently. */
  failure(error: unknown, windowMessage: string, failedPrefix: string) {
    if (
      error instanceof WhatsAppApiError &&
      error.code === ERROR_REENGAGEMENT_REQUIRED
    )
      return domainError('whatsapp_window_closed', windowMessage);
    return domainError(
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

  /** Sends a location pin and stores it as an inbound one reads: the name and the address. */
  async sendLocation(
    conversation: ConversationWithCustomer,
    location: { latitude: number; longitude: number; name: string; address: string },
    options: { senderType: SenderType },
  ): Promise<Message> {
    const { wamid } = await this.gateway.client().sendLocation({ to: this.phoneOf(conversation), ...location });
    return this.store(conversation.id, wamid, `${location.name} — ${location.address}`, 'location', options);
  }

  /** Sends cards to swipe through and stores `shownAs`, what staff see in the conversation. */
  async sendCarousel(
    conversation: ConversationWithCustomer,
    carousel: { text: string; cards: { picture: string; text: string; button: string; url: string }[] },
    shownAs: string,
    options: { senderType: SenderType },
  ): Promise<Message> {
    const { wamid } = await this.gateway.client().sendCarousel({ to: this.phoneOf(conversation), bodyText: carousel.text, cards: carousel.cards });
    return this.store(conversation.id, wamid, shownAs, 'interactive', options);
  }

  /**
   * Sends an approved Meta template (the only way to reach a customer once the 24-hour window closed) and
   * stores `shownAs`, the text staff see in the conversation. When the studio's own wording of the template is in
   * use (BC-101), that wording is sent, and stored as the customer reads it.
   */
  async sendTemplate(
    conversation: ConversationWithCustomer,
    template: { name: string; params: string[]; language?: string },
    shownAs: string,
    options: { senderType: SenderType },
  ): Promise<Message> {
    const client = this.gateway.client();
    const send = await this.wordings.resolve(template.name, template.language, template.params);
    let wamid: string;
    try {
      ({ wamid } = await client.sendTemplate({
        to: this.phoneOf(conversation),
        templateName: send.name,
        languageCode: template.language ?? 'he',
        components: send.params.length ? [{ type: 'body', parameters: send.params.map((text) => ({ type: 'text', text: templateParam(text) })) }] : [],
      }));
    } catch (error) {
      throw this.failure(error, 'שליחת התבנית נכשלה.', 'שליחת התבנית נכשלה');
    }
    return this.store(conversation.id, wamid, send.body ?? shownAs, 'template', options);
  }

  /** Whether Meta approved the template (the original, or the studio's wording of it) in the language; a failed look counts as no. */
  async hasApprovedTemplate(name: string, language: string): Promise<boolean> {
    const send = await this.wordings.resolve(name, language, TEMPLATE_CATALOG[name]?.variables.map((v) => v.key) ?? []);
    const approved = await this.gateway.client().getApprovedTemplates().catch(() => []);
    return approved.some((t) => t.name === send.name && t.language === language);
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
      clientId?: string;
    },
    media?: MediaColumns,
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
      ...media,
      clientId: options.clientId,
    });
    return message;
  }
}
