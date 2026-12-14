import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { type BotQuestion, botQuestionSchema, readBotQuestion } from './bot-question.rules.js';

/** The only writer of `Conversation.botQuestion`. A new question replaces the last; null clears it. */
@Injectable()
export class BotQuestionService {
  async current(tx: Tx, conversationId: string): Promise<BotQuestion | null> {
    const row = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { botQuestion: true } });
    return readBotQuestion(row.botQuestion);
  }

  async set(tx: Tx, conversationId: string, question: BotQuestion | null): Promise<void> {
    await tx.conversation.update({
      where: { id: conversationId },
      data: { botQuestion: question ? botQuestionSchema.parse(question) : Prisma.DbNull },
    });
  }
}
