import { Injectable } from '@nestjs/common';
import type { Message, Prisma } from '../../generated/prisma/client.js';
import { EventsService } from '../../infra/events/events.service.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { windowExpiresAfter } from './whatsapp-window.rules.js';
import { previewOf } from './conversation-preview.rules.js';

export type RecordMessageInput = Pick<
  Prisma.MessageUncheckedCreateInput,
  | 'conversationId'
  | 'whatsappMessageId'
  | 'direction'
  | 'senderType'
  | 'type'
  | 'timestamp'
> &
  Partial<
    Pick<
      Prisma.MessageUncheckedCreateInput,
      | 'senderStaffId'
      | 'body'
      | 'mediaKey'
      | 'status'
      | 'replyToWamid'
      | 'errorDetail'
      | 'mediaCategory'
      | 'appointmentId'
      | 'seen'
    >
  >;

/**
 * The single writer of messages. Every sender (webhook, bot, staff, assistant, templates) goes through
 * `record`, so none has to remember to refresh the inbox line. This replaces the PocketBase hook
 * `conversation-preview`, and also keeps `lastMessageAt` and the 24-hour window current.
 */
@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  async exists(whatsappMessageId: string): Promise<boolean> {
    return (
      (await this.prisma.message.count({ where: { whatsappMessageId } })) > 0
    );
  }

  /**
   * Stores a message and updates its conversation in one transaction. A message with a WhatsApp id that
   * already exists (the webhook delivers retries) is not stored twice: `created` is false and the
   * conversation is left alone.
   */
  async record(
    input: RecordMessageInput,
  ): Promise<{ message: Message; created: boolean }> {
    try {
      const message = await this.prisma.$transaction(async (tx) => {
        const created = await tx.message.create({ data: input });
        const preview = previewOf({
          whatsappMessageId: created.whatsappMessageId,
          type: created.type,
          body: created.body,
        });
        if (preview !== null) {
          await tx.conversation.update({
            where: { id: created.conversationId },
            data: {
              lastMessagePreview: preview,
              lastMessageSender: created.senderType,
            },
          });
        }
        // Only moves forward, so a late-arriving older message cannot send the conversation back down the inbox.
        await tx.conversation.updateMany({
          where: {
            id: created.conversationId,
            OR: [
              { lastMessageAt: null },
              { lastMessageAt: { lt: created.timestamp } },
            ],
          },
          data: { lastMessageAt: created.timestamp },
        });
        // The customer's own message is what keeps WhatsApp's 24-hour window open.
        if (created.direction === 'inbound')
          await tx.conversation.update({
            where: { id: created.conversationId },
            data: { whatsappWindowExpiresAt: windowExpiresAfter(new Date()) },
          });
        return created;
      });
      this.events.emit({
        type: 'message.created',
        conversationId: message.conversationId,
        messageId: message.id,
      });
      this.events.emit({
        type: 'conversation.updated',
        conversationId: message.conversationId,
      });
      return { message, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.prisma.message.findUniqueOrThrow({
        where: { whatsappMessageId: input.whatsappMessageId },
      });
      return { message: existing, created: false };
    }
  }
}
