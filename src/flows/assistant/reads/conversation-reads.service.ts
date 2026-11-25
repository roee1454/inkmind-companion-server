import { Injectable } from '@nestjs/common';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { Conversation, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';

/** What the conversation tools read: WhatsApp chats, their messages and who is waiting. */
@Injectable()
export class AssistantConversationReads {
  constructor(private readonly prisma: PrismaService) {}

  /** One chat by its id or its customer's, with the customer and the active project. */
  find(by: { conversationId?: string; customerId?: string }) {
    const where: Prisma.ConversationWhereInput | null = by.conversationId
      ? { id: by.conversationId }
      : by.customerId
        ? { customerId: by.customerId }
        : null;
    return where
      ? this.prisma.conversation.findFirst({
          where,
          include: { customer: true, activeProject: true },
        })
      : Promise.resolve(null);
  }

  ofCustomer(customerId: string): Promise<Conversation | null> {
    return this.prisma.conversation.findUnique({ where: { customerId } });
  }

  latestMessages(conversationId: string, limit: number) {
    return this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });
  }

  unreadCount(conversationId: string) {
    return this.prisma.message.count({
      where: { conversationId, direction: 'inbound', seen: false },
    });
  }

  /** Most recently active chats first, with how many unseen customer messages each holds. */
  async recent(filter: {
    status?: Conversation['status'];
    state?: ConversationState;
    take: number;
  }) {
    const rows = await this.prisma.conversation.findMany({
      where: { status: filter.status, state: filter.state },
      include: { customer: true, activeProject: true },
      orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      take: filter.take,
    });
    const unread = new Map(
      (
        await this.prisma.message.groupBy({
          by: ['conversationId'],
          where: {
            conversationId: { in: rows.map((c) => c.id) },
            direction: 'inbound',
            seen: false,
          },
          _count: { _all: true },
        })
      ).map((u) => [u.conversationId, u._count._all]),
    );
    return { rows, unread };
  }

  searchMessages(input: {
    conversationId?: string;
    query: string;
    limit: number;
  }) {
    return this.prisma.message.findMany({
      where: {
        conversationId: input.conversationId,
        body: { contains: input.query, mode: 'insensitive' },
      },
      include: { conversation: { include: { customer: true } } },
      orderBy: { timestamp: 'desc' },
      take: input.limit,
    });
  }
}
