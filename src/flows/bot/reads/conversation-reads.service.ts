import { Injectable } from '@nestjs/common';
import type {
  Conversation,
  Customer,
  Message,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { burstText, CUSTOMER_WORD_TYPES } from '../rails/burst.rules.js';

/** What the bot reads about the conversation it is answering: the row, its customer and its messages. */
@Injectable()
export class BotConversationReads {
  constructor(private readonly prisma: PrismaService) {}

  conversation(id: string): Promise<Conversation> {
    return this.prisma.conversation.findUniqueOrThrow({ where: { id } });
  }

  customer(id: string): Promise<Customer> {
    return this.prisma.customer.findUniqueOrThrow({ where: { id } });
  }

  /** Oldest first. Only the newest window is loaded: the whole conversation is never needed. */
  async recentMessages(
    conversationId: string,
    limit: number,
  ): Promise<Message[]> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });
    return rows.reverse();
  }

  /** When the customer last wrote, or null if never. */
  async lastInboundAt(conversationId: string): Promise<Date | null> {
    const last = await this.prisma.message.findFirst({
      where: { conversationId, direction: 'inbound' },
      orderBy: { timestamp: 'desc' },
      select: { timestamp: true },
    });
    return last?.timestamp ?? null;
  }

  /**
   * What the customer wrote in the current booking session (the newest 40 messages with words: texts, captions,
   * voice-note transcripts), one block of text, oldest first.
   */
  async inboundText(conversationId: string): Promise<string> {
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      select: { bookingSessionStartedAt: true },
    });
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId,
        direction: 'inbound',
        type: { in: [...CUSTOMER_WORD_TYPES] },
        ...(conversation.bookingSessionStartedAt
          ? { timestamp: { gte: conversation.bookingSessionStartedAt } }
          : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: 40,
      select: { direction: true, type: true, body: true },
    });
    return burstText(rows.reverse());
  }

  async hasInboundImage(conversationId: string): Promise<boolean> {
    return (
      (await this.prisma.message.count({
        where: { conversationId, direction: 'inbound', type: 'image' },
      })) > 0
    );
  }

  /** The last health declaration notice sent in this conversation, by template or by its wording. */
  lastHealthDeclarationNotice(conversationId: string): Promise<Message | null> {
    return this.prisma.message.findFirst({
      where: {
        conversationId,
        direction: 'outbound',
        OR: [{ type: 'template' }, { body: { contains: 'הצהרת בריאות' } }],
      },
      orderBy: { timestamp: 'desc' },
    });
  }

  /** Voice notes with a file and no text yet, oldest first. */
  pendingAudio(conversationId: string): Promise<Message[]> {
    return this.prisma.message.findMany({
      where: {
        conversationId,
        type: 'audio',
        body: '',
        mediaKey: { not: null },
      },
      orderBy: { timestamp: 'asc' },
    });
  }
}
