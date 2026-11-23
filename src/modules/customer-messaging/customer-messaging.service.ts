import { Injectable } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type {
  Conversation,
  Customer,
  Message,
} from '../../generated/prisma/client.js';
import type { MessageType, SenderType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ObjectStorage } from '../../infra/storage/object-storage.js';
import {
  ERROR_PROXIMITY_TEST_RECIPIENT,
  ERROR_REENGAGEMENT_REQUIRED,
  WhatsAppApiError,
  type TemplateComponent,
  type WhatsAppClient,
} from '../../integrations/whatsapp/whatsapp.client.js';
import {
  ConversationStateService,
  type ConversationStart,
} from '../conversation-state/conversation-state.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { MessagesService } from '../conversations/messages.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';
import { windowOpen } from '../conversations/whatsapp-window.rules.js';

export const WINDOW_CLOSED_MESSAGE =
  'לא ניתן לשלוח הודעה חופשית — הלקוח/ה מחוץ לחלון 24 השעות של וואטסאפ. אפשר לשלוח רק תבנית מאושרת עד שהלקוח/ה יכתבו שוב.';
const SEND_FAILED_MESSAGE = 'שליחת ההודעה נכשלה';

export type OutgoingContent =
  | { type: 'text'; body: string; replyToWamid?: string }
  | {
      type: 'template';
      name: string;
      languageCode: string;
      components?: TemplateComponent[];
      /** What the thread shows for the template. */
      renderedBody: string;
    }
  | {
      type: 'media';
      bytes: Buffer;
      mimeType: string;
      filename: string;
      caption?: string;
      replyToWamid?: string;
    };

export interface MessageSender {
  senderType: SenderType;
  senderStaffId?: string;
}

/** Where a message goes: an existing conversation, or a customer who may not have one yet. */
export type SendTarget =
  | { conversationId: string }
  | { customerId: string; startAs?: ConversationStart };

/**
 * The one way to talk to a customer on WhatsApp: checks the 24-hour window, sends, maps WhatsApp's errors
 * to domain errors and stores what went out. Callers decide what to say and what to do when it fails.
 */
@Injectable()
export class CustomerMessaging {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
    private readonly conversations: ConversationsService,
    private readonly machine: ConversationStateService,
    private readonly storage: ObjectStorage,
  ) {}

  /** 409 with one explanation when free-form messages cannot go out; for checks before work is done. */
  assertWindowOpen(conversation: Conversation | null): void {
    if (!windowOpen(conversation))
      throw domainError(409, 'whatsapp_window_closed', WINDOW_CLOSED_MESSAGE);
  }

  async send(
    target: SendTarget,
    content: OutgoingContent,
    sender: MessageSender,
  ): Promise<Message> {
    const { conversation, customer } = await this.resolve(target);
    if (!customer.phone)
      throw domainError(
        409,
        'conversation_without_phone',
        'ללקוח/ה אין מספר טלפון תקין לשליחת וואטסאפ.',
      );
    if (content.type !== 'template') this.assertWindowOpen(conversation);

    const client = this.gateway.client();
    const sent = await this.transmit(client, customer.phone, content);
    const conversationId =
      conversation?.id ??
      (await this.startConversation(customer.id, target)).id;
    const { message } = await this.messages.record({
      conversationId,
      whatsappMessageId: sent.wamid,
      direction: 'outbound',
      senderType: sender.senderType,
      senderStaffId: sender.senderStaffId,
      type: sent.type,
      body:
        content.type === 'text'
          ? content.body
          : content.type === 'template'
            ? content.renderedBody
            : (content.caption ?? ''),
      status: 'sent',
      seen: true,
      timestamp: new Date(),
      replyToWamid:
        content.type === 'template' ? undefined : content.replyToWamid,
      mediaKey: sent.mediaKey,
    });
    return message;
  }

  /** A customer with no conversation can only be reached by a template, which opens one. */
  private startConversation(customerId: string, target: SendTarget) {
    const start = 'startAs' in target ? target.startAs : undefined;
    if (!start)
      throw domainError(404, 'conversation_not_found', 'השיחה לא נמצאה.');
    return this.machine.startConversation(customerId, start);
  }

  private async resolve(
    target: SendTarget,
  ): Promise<{ conversation: Conversation | null; customer: Customer }> {
    if ('conversationId' in target) {
      const conversation = await this.conversations.withCustomer(
        target.conversationId,
      );
      return { conversation, customer: conversation.customer };
    }
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: target.customerId },
    });
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });
    return { conversation, customer };
  }

  private async transmit(
    client: WhatsAppClient,
    to: string,
    content: OutgoingContent,
  ): Promise<{ wamid: string; type: MessageType; mediaKey?: string }> {
    try {
      if (content.type === 'text') {
        const { wamid } = await client.sendText({
          to,
          body: content.body,
          replyToWamid: content.replyToWamid,
        });
        return { wamid, type: 'text' };
      }
      if (content.type === 'template') {
        const { wamid } = await client.sendTemplate({
          to,
          templateName: content.name,
          languageCode: content.languageCode,
          components: content.components,
        });
        return { wamid, type: 'template' };
      }
      const { mediaId } = await client.uploadMedia(
        new Blob([new Uint8Array(content.bytes)], { type: content.mimeType }),
        content.mimeType,
      );
      const type = mediaTypeOf(content.mimeType);
      const { wamid } = await client.sendMedia({
        to,
        type,
        mediaId,
        caption: content.caption || undefined,
        filename: content.filename,
        replyToWamid: content.replyToWamid,
      });
      const mediaKey = `messages/${wamid}/${content.filename}`;
      await this.storage.put(mediaKey, content.bytes, content.mimeType);
      return { wamid, type, mediaKey };
    } catch (error) {
      throw sendFailure(error);
    }
  }
}

function mediaTypeOf(
  mimeType: string,
): 'image' | 'audio' | 'video' | 'document' {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

function sendFailure(error: unknown) {
  if (error instanceof WhatsAppApiError) {
    if (error.code === ERROR_REENGAGEMENT_REQUIRED)
      return domainError(409, 'whatsapp_window_closed', WINDOW_CLOSED_MESSAGE);
    if (error.code === ERROR_PROXIMITY_TEST_RECIPIENT)
      return domainError(
        422,
        'whatsapp_recipient_not_allowed',
        'המספר אינו ברשימת מקבלי הבדיקה של וואטסאפ.',
      );
    return domainError(
      502,
      'whatsapp_send_failed',
      `${SEND_FAILED_MESSAGE}: ${error.message}`,
    );
  }
  return domainError(502, 'whatsapp_send_failed', `${SEND_FAILED_MESSAGE}.`);
}
