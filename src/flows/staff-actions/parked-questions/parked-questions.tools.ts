import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { answerParkedQuestionSchema, parkedQuestionsQuerySchema, resolveParkedQuestionSchema } from './parked-questions.dto.js';
import { ParkedQuestionActions } from './parked-questions.service.js';

const questionId = z.string().min(1).describe('The question (list_parked_questions).');

/** BC-087 for staff: the questions the bot passed on while it kept booking. */
@Injectable()
export class ParkedQuestionTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly questions: ParkedQuestionActions,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'list_parked_questions',
        description: 'Questions the bot could not answer and passed to staff while it carried on with the booking, oldest first.',
        input: parkedQuestionsQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.questions.list(query),
    );
    defineTool(
      server,
      actor,
      {
        name: 'answer_parked_question',
        description:
          'Send the answer to the customer as staff; the bot keeps the conversation. Answer only what you know from the studio data: never invent a price, an address or a policy. `saveAsFaq` also teaches the bot the answer, so use it only when the studio asked for that.',
        input: { questionId, ...answerParkedQuestionSchema.shape },
        effect: 'customer',
      },
      ({ questionId: id, ...dto }) => this.questions.answer(id, actor, dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'close_parked_question',
        description: 'Close a question without sending anything: it was answered another way, or needs no answer.',
        input: { questionId, ...resolveParkedQuestionSchema.shape },
        effect: 'write',
      },
      async ({ questionId: id, ...dto }) => {
        await this.questions.resolve(id, actor, dto);
        return { ok: true };
      },
    );
  }
}
