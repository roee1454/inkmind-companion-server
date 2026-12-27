import { Injectable } from '@nestjs/common';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { ChangeRow } from '../../platform/live/change-log.service.js';
import type { LiveChange } from './protocol.rules.js';

/**
 * Turns change-log rows into what the stream sends. The chat entities go whole, as their REST routes give
 * them, so a new message or an inbox row needs no request; the rest go as ids, and the app loads them.
 * A message, a bot turn, a parked question or the customer changes the conversation's inbox row too (unread count,
 * preview, waiting draft, open questions, the customer's name and blacklist mark), so that row is sent with it.
 */
@Injectable()
export class EntityLoader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
  ) {}

  async load(rows: ChangeRow[]): Promise<LiveChange[]> {
    const ids = (entity: string, op: 'upsert' | 'delete') =>
      rows
        .filter((r) => r.entity === entity && r.op === op)
        .map((r) => r.entityId);

    const messages = await this.prisma.message.findMany({
      where: { id: { in: ids('message', 'upsert') } },
      include: { senderStaff: { select: { name: true } }, answered: { select: { id: true } } },
    });
    const turns = await this.prisma.botTurn.findMany({
      where: { id: { in: ids('bot_turn', 'upsert') } },
      select: { conversationId: true },
    });
    // BC-087: a parked question changes its conversation's inbox row (the count of open questions).
    const parked = await this.prisma.parkedQuestion.findMany({
      where: { id: { in: ids('parked_question', 'upsert') } },
      select: { conversationId: true },
    });
    // BC-102: a customer's name and blacklist mark show on their inbox row.
    const customerIds = ids('customer', 'upsert');
    const ofCustomers = customerIds.length
      ? await this.prisma.conversation.findMany({
          where: { customerId: { in: customerIds } },
          select: { id: true },
        })
      : [];
    const conversationIds = [
      ...new Set([
        ...ids('conversation', 'upsert'),
        ...messages.map((m) => m.conversationId),
        ...turns.map((t) => t.conversationId),
        ...parked.map((q) => q.conversationId),
        ...ofCustomers.map((c) => c.id),
      ]),
    ];
    const summaries = conversationIds.length
      ? await this.conversations.summaries(conversationIds)
      : [];

    const out: LiveChange[] = [];
    const sentConversations = new Set<string>();
    for (const r of rows) {
      if (r.op === 'delete') {
        out.push({ entity: r.entity, id: r.entityId, op: 'delete' });
      } else if (r.entity === 'message') {
        const m = messages.find((x) => x.id === r.entityId);
        // Gone since it was written (its conversation was deleted): the delete row follows.
        if (!m) continue;
        out.push({
          entity: 'message',
          id: m.id,
          op: 'upsert',
          conversationId: m.conversationId,
          data: await this.conversations.toMessageDto(m),
        });
      } else if (r.entity !== 'conversation') {
        out.push({ entity: r.entity, id: r.entityId, op: 'upsert' });
      }
    }
    // Inbox rows last, so an app that applies changes in order shows the message before the row moves.
    for (const s of summaries) {
      if (sentConversations.has(s.id)) continue;
      sentConversations.add(s.id);
      out.push({ entity: 'conversation', id: s.id, op: 'upsert', data: s });
    }
    return out;
  }
}
