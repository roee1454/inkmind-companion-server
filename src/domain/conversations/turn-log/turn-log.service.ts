import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { type BotTurnEnd, botTurnEndSchema, type BotTurnEntry, botTurnEntrySchema } from './turn-log.rules.js';

/** The only writer of `bot_turns`: one row per customer turn the new engine handled, ended once its reply is settled. */
@Injectable()
export class BotTurnLogService {
  async record(tx: Tx, entry: BotTurnEntry): Promise<string> {
    const e = botTurnEntrySchema.parse(entry);
    const row = await tx.botTurn.create({
      data: {
        conversationId: e.conversationId,
        messageId: e.messageId,
        focusEntity: e.focus?.entity ?? null,
        focusId: e.focus?.id ?? null,
        focusState: e.focus?.state ?? null,
        question: e.question ?? Prisma.DbNull,
        interpretation: e.interpretation ?? Prisma.DbNull,
        decision: e.decision,
        costUsd: e.costUsd,
      },
      select: { id: true },
    });
    return row.id;
  }

  /** A reply kept for staff at the supervised level; the outcome stays open until they act on it. A newer draft drops the older ones. */
  async draft(tx: Tx, id: string, text: string): Promise<void> {
    const turn = await tx.botTurn.update({ where: { id }, data: { replyText: text }, select: { conversationId: true } });
    await tx.botTurn.updateMany({
      where: { conversationId: turn.conversationId, id: { not: id }, outcome: null, replyText: { not: null } },
      data: { outcome: 'draft_discarded' },
    });
  }

  /** The draft waiting for staff in a conversation, if any. */
  pendingDraft(db: Tx | PrismaService, conversationId: string) {
    return db.botTurn.findFirst({
      where: { conversationId, outcome: null, replyText: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, replyText: true, createdAt: true },
    });
  }

  /** Settles a pending draft once; false when it was already settled (sent, dropped or replaced). */
  async settleDraft(tx: Tx, id: string, end: BotTurnEnd): Promise<boolean> {
    const e = botTurnEndSchema.parse(end);
    const r = await tx.botTurn.updateMany({
      where: { id, outcome: null, replyText: { not: null } },
      data: { outcome: e.outcome, staffText: e.staffText ?? null },
    });
    return r.count === 1;
  }

  /**
   * Turns that started before `before` and never ended (no outcome, no draft): the process died between saving the turn
   * and sending its reply, or the turn threw. Oldest first, one per conversation.
   */
  async unfinished(db: Tx | PrismaService, since: Date, before: Date): Promise<{ id: string; conversationId: string; createdAt: Date }[]> {
    const rows = await db.botTurn.findMany({
      where: { outcome: null, replyText: null, createdAt: { gte: since, lt: before } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, conversationId: true, createdAt: true },
    });
    const seen = new Set<string>();
    return rows.filter((r) => !seen.has(r.conversationId) && seen.add(r.conversationId));
  }

  /** Ends the conversation's turns that never ended: handed to staff, or sent when the reply went out before a restart (BC-078). */
  async endUnfinished(tx: Tx, conversationId: string, outcome: 'handed_off' | 'sent' = 'handed_off'): Promise<void> {
    await tx.botTurn.updateMany({ where: { conversationId, outcome: null, replyText: null }, data: { outcome } });
  }

  async end(tx: Tx, id: string, end: BotTurnEnd): Promise<void> {
    const e = botTurnEndSchema.parse(end);
    await tx.botTurn.update({ where: { id }, data: { outcome: e.outcome, replyText: e.replyText, staffText: e.staffText } });
  }
}
