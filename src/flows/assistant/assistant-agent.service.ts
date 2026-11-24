import { Injectable } from '@nestjs/common';
import { generateText, stepCountIs } from 'ai';
import type { ModelMessage } from 'ai';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { KeyedLock } from '../../platform/common/concurrency/keyed-lock.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { coalesceHistory } from '../../integrations/anthropic/coalesce-history.js';
import {
  SYSTEM_AI_MAX_TOKENS,
  SYSTEM_AI_MODEL,
} from '../../integrations/anthropic/defaults.js';
import { buildGenerationParams } from '../../integrations/anthropic/generation-params.js';
import { ModelProvider } from '../../integrations/anthropic/model-provider.client.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { AssistantCalendarReads } from './assistant-calendar-reads.service.js';
import { AssistantActionStore } from './assistant-action-store.service.js';
import { toMessageDto } from './assistant.mapper.js';
import { buildAssistantSystemPrompt } from './assistant-prompts.rules.js';
import { AssistantToolRegistry } from './assistant-tool-registry.service.js';
import type { AssistantProposal } from './assistant-tool.rules.js';
import type { McpActionDto, McpMessageDto } from './assistant.dto.js';
import type { JsonValue, McpToolCallSummary } from './assistant.rules.js';

const HISTORY_LIMIT = 20;
const MAX_TOOL_STEPS = 6;

export interface AssistantTurnResult {
  ownerMessage: McpMessageDto;
  assistantMessage: McpMessageDto;
  actions: McpActionDto[];
}

/**
 * One turn of the staff assistant: the owner's text in, the model's answer plus any proposed actions
 * out. Independent of the customer bot (own prompt, own tools, own storage) and channel-agnostic: it
 * knows a conversation id and a text, never how the message arrived.
 */
@Injectable()
export class AssistantAgentService {
  /** Two sends into one conversation would interleave their histories; they queue instead. */
  private readonly lock = new KeyedLock();

  constructor(
    private readonly prisma: PrismaService,
    private readonly calendarReads: AssistantCalendarReads,
    private readonly models: ModelProvider,
    private readonly settings: SettingsService,
    private readonly registry: AssistantToolRegistry,
    private readonly actions: AssistantActionStore,
  ) {}

  runTurn(input: {
    actor: AuthUser;
    conversationId: string;
    text: string;
  }): Promise<AssistantTurnResult> {
    return this.lock.runExclusive(
      input.conversationId,
      () => this.turn(input),
      120_000,
    );
  }

  private async turn({
    actor,
    conversationId,
    text,
  }: {
    actor: AuthUser;
    conversationId: string;
    text: string;
  }): Promise<AssistantTurnResult> {
    const [recent, settings, staff] = await Promise.all([
      this.prisma.mcpMessage.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'desc' },
        take: HISTORY_LIMIT,
      }),
      this.settings.get(),
      this.calendarReads.staff(actor.id),
    ]);
    const history = recent.reverse();

    const ownerMessage = await this.prisma.mcpMessage.create({
      data: { conversationId, role: 'owner', body: text },
    });

    const messages = coalesceHistory([
      ...history.map((r): ModelMessage => ({
        role: r.role === 'owner' ? 'user' : 'assistant',
        content: r.body || '',
      })),
      { role: 'user', content: text },
    ]);

    const proposals: AssistantProposal[] = [];
    const result = await generateText({
      model: this.models.instance(SYSTEM_AI_MODEL),
      system: buildAssistantSystemPrompt({ staffName: staff.name }),
      messages,
      tools: this.registry.build({ actor, proposals }),
      stopWhen: stepCountIs(MAX_TOOL_STEPS),
      ...buildGenerationParams(SYSTEM_AI_MODEL, {
        temperature: settings.aiTemperature,
        maxTokens: SYSTEM_AI_MAX_TOKENS,
      }),
    }).catch(() => {
      throw domainError(
        502,
        'assistant_model_failed',
        'העוזר לא הצליח לענות כרגע. נסו שוב.',
      );
    });

    const toolCalls: McpToolCallSummary[] = (result.toolCalls || []).map(
      (call) => {
        const output = (result.toolResults || []).find(
          (r) => r.toolCallId === call.toolCallId,
        )?.output as
          { status?: string; message?: string; data?: JsonValue } | undefined;
        return {
          toolName: call.toolName,
          args: (call.input || {}) as Record<string, JsonValue>,
          status: (output?.status as McpToolCallSummary['status']) || 'success',
          summary: output?.message || call.toolName,
          rowCount: Array.isArray(output?.data)
            ? output.data.length
            : undefined,
          // 20 rows are enough for "show data" and keep a big list from bloating the column.
          data: Array.isArray(output?.data)
            ? output.data.slice(0, 20)
            : output?.data,
        };
      },
    );

    const { assistantMessage, actions } = await this.prisma.$transaction(
      async (tx) => {
        const message = await tx.mcpMessage.create({
          data: {
            conversationId,
            role: 'assistant',
            body: result.text.trim(),
            toolCalls: toolCalls as unknown as Prisma.InputJsonValue,
          },
        });
        const created: McpActionDto[] = [];
        for (const proposal of proposals)
          created.push(
            await this.actions.createPending(
              { conversationId, messageId: message.id, ...proposal },
              tx,
            ),
          );
        await tx.mcpConversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: new Date() },
        });
        return { assistantMessage: message, actions: created };
      },
    );

    return {
      ownerMessage: toMessageDto(ownerMessage),
      assistantMessage: toMessageDto(assistantMessage),
      actions,
    };
  }
}
