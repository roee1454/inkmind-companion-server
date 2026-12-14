import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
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

  /** A reply kept for staff at the supervised level; the outcome stays open until they act on it. */
  async draft(tx: Tx, id: string, text: string): Promise<void> {
    await tx.botTurn.update({ where: { id }, data: { replyText: text } });
  }

  async end(tx: Tx, id: string, end: BotTurnEnd): Promise<void> {
    const e = botTurnEndSchema.parse(end);
    await tx.botTurn.update({ where: { id }, data: { outcome: e.outcome, replyText: e.replyText, staffText: e.staffText } });
  }
}
