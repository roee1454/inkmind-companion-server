import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { ConversationDto } from '../conversations.dto.js';
import { ConversationsService } from '../conversations.service.js';
import type { ConversationMarksDto } from './marks.dto.js';

/** How many conversations a staff member keeps at the top, as in WhatsApp: more would be a second list. */
const MAX_PINS = 3;

/** What staff do to an inbox row (BC-197). The one writer of `conversation_preferences`. */
@Injectable()
export class ConversationMarksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly conversations: ConversationsService,
  ) {}

  /** Puts the marks on, or takes them off, and answers with the row as it is now. Doing it twice changes nothing more. */
  async set(conversationId: string, staffId: string, marks: ConversationMarksDto): Promise<ConversationDto> {
    const { unread, archived, pinned, muted } = marks;
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.conversation.findUnique({ where: { id: conversationId }, select: { archivedAt: true } });
      if (!row) throw domainError('conversation_not_found');
      const shared = {
        ...(unread ? { markedUnread: true } : {}),
        ...(archived === undefined || archived === (row.archivedAt !== null) ? {} : { archivedAt: archived ? new Date() : null }),
      };
      if (Object.keys(shared).length) await tx.conversation.update({ where: { id: conversationId }, data: shared });
      if (pinned) await this.refuseFourth(tx, conversationId, staffId);
      if (pinned !== undefined || muted !== undefined) {
        const now = new Date();
        const own = {
          ...(pinned === undefined ? {} : { pinnedAt: pinned ? now : null }),
          ...(muted === undefined ? {} : { mutedAt: muted ? now : null }),
        };
        await tx.conversationPreference.upsert({
          where: { conversationId_staffId: { conversationId, staffId } },
          create: { conversationId, staffId, ...own },
          update: own,
        });
      }
    });
    this.events.emit({ type: 'conversation.updated', conversationId });
    const [summary] = await this.conversations.summaries([conversationId]);
    if (!summary) throw domainError('conversation_not_found');
    return summary;
  }

  /** An archived conversation keeps its pin for when it comes back, and does not take one of the places meanwhile. */
  private async refuseFourth(tx: Tx, conversationId: string, staffId: string): Promise<void> {
    // Two pins at once would both count two others: the member's row makes them take turns.
    await tx.$queryRaw`SELECT 1 FROM "staff" WHERE "id" = ${staffId} FOR UPDATE`;
    const others = await tx.conversationPreference.count({
      where: { staffId, pinnedAt: { not: null }, conversationId: { not: conversationId }, conversation: { archivedAt: null } },
    });
    if (others >= MAX_PINS) throw domainError('pin_limit_reached');
  }
}
