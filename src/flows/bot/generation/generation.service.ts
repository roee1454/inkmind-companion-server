import { Injectable } from '@nestjs/common';
import { generateText, stepCountIs } from 'ai';
import {
  SYSTEM_AI_EFFORT,
  SYSTEM_AI_MAX_TOKENS,
  SYSTEM_AI_MODEL,
} from '../../../integrations/anthropic/defaults.js';
import { buildGenerationParams } from '../../../integrations/anthropic/generation-params.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import {
  applyFactGuards,
  type ConversationFacts,
} from './fact-guards.rules.js';
import { getAllowedToolNames } from '../prompts/prompts.rules.js';
import type { BotToolsContext, BotToolsService } from './tools.service.js';
import type { TurnPrompt } from '../turn/turn-prompt.rules.js';

const MAX_TOOL_STEPS = 5;

export type BotTools = ReturnType<BotToolsService['build']>;

/**
 * Keeps every tool in the request and refuses, at run time, the ones the conversation state or facts
 * rule out. The refusal tells the model which tools it may use instead.
 */
export function gateTools(
  tools: BotTools,
  allowedNow: () => string[],
): BotTools {
  const gated: Record<string, unknown> = {};
  for (const [name, definition] of Object.entries(tools)) {
    const execute = definition.execute;
    gated[name] = {
      ...definition,
      execute: execute
        ? (input: unknown, options: unknown) => {
            if (!allowedNow().includes(name)) {
              return {
                status: 'error',
                message: `הכלי ${name} אינו זמין בשלב הנוכחי של השיחה. השתמש רק בכלים המופיעים ב-tools_guide.`,
              };
            }
            return (execute as (i: unknown, o: unknown) => unknown)(
              input,
              options,
            );
          }
        : undefined,
    };
  }
  return gated as BotTools;
}

export interface BotGenerationResult {
  text: string;
  steps: number;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  cacheReadTokens: number | undefined;
  cacheWriteTokens: number | undefined;
  /** One `in/cached/written/out` entry per step, to see where the cache breaks inside a turn. */
  stepUsage: string;
}

/** Lets the model answer one turn: the prompt, the tools it may call at each step, and when to stop. */
@Injectable()
export class BotGeneration {
  constructor(private readonly models: ModelProvider) {}

  async generate(input: {
    prompt: TurnPrompt;
    tools: ReturnType<BotToolsService['build']>;
    /** Live: the tools update it mid-turn, and the tool set is re-gated from it at every step. */
    toolsCtx: BotToolsContext;
    facts: ConversationFacts;
    signal: AbortSignal;
    /** The model that answers: the strong one, or the cheap one the router picked. */
    model: string;
  }): Promise<BotGenerationResult> {
    const { prompt, tools, toolsCtx, facts } = input;
    const staffCallReason = toolsCtx.staffCallReason ?? null;
    const result = await generateText({
      model: this.models.instance(input.model),
      // One system message that is identical for every conversation, so every customer reads the same
      // cache entry. Customers answer minutes apart, so it lives an hour. The state block and the
      // per-turn context are in the last user message (`TurnPrompt.dynamicPrompt`).
      system: {
        role: 'system' as const,
        content: prompt.staticPrompt,
        providerOptions: {
          anthropic: {
            cacheControl: { type: 'ephemeral' as const, ttl: '1h' as const },
          },
        },
      },
      messages: prompt.history,
      // The same tool list on every step of every turn: a changing list breaks the cache, which is
      // rendered from the tools down. The state decides what a tool may do when it runs.
      tools: gateTools(tools, () =>
        applyFactGuards(
          getAllowedToolNames(
            toolsCtx.conversationState,
            toolsCtx.conversationStatus === 'escalated',
            toolsCtx.staffCallReason ?? staffCallReason,
            Boolean(prompt.activeStaffInstruction),
          ),
          facts,
        ),
      ),
      stopWhen: ({ steps }) =>
        stepCountIs(MAX_TOOL_STEPS)({ steps }) ||
        Boolean(toolsCtx.didSendMessage) ||
        Boolean(toolsCtx.heldBack),
      // Thinking tokens are billed as output; chat does not need the API default depth.
      providerOptions: {
        anthropic: {
          effort: input.model === SYSTEM_AI_MODEL ? SYSTEM_AI_EFFORT : 'low',
        },
      },
      abortSignal: input.signal,
      ...buildGenerationParams(input.model, {
        temperature: 0,
        maxTokens: SYSTEM_AI_MAX_TOKENS,
      }),
    });
    return {
      text: result.text,
      steps: result.steps.length,
      inputTokens: result.totalUsage.inputTokens,
      outputTokens: result.totalUsage.outputTokens,
      cacheReadTokens: result.totalUsage.inputTokenDetails.cacheReadTokens,
      cacheWriteTokens: result.totalUsage.inputTokenDetails.cacheWriteTokens,
      stepUsage: result.steps
        .map(
          (s) =>
            `${s.usage.inputTokens ?? '?'}/${s.usage.inputTokenDetails.cacheReadTokens ?? '?'}/${s.usage.inputTokenDetails.cacheWriteTokens ?? '?'}/${s.usage.outputTokens ?? '?'}`,
        )
        .join(','),
    };
  }
}
