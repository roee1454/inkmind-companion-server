import { Injectable } from '@nestjs/common';
import { generateText, stepCountIs } from 'ai';
import {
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

export interface BotGenerationResult {
  text: string;
  steps: number;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  /** Of the input tokens, those read from the prompt cache (the input total counts every tool step). */
  cachedInputTokens: number | undefined;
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
  }): Promise<BotGenerationResult> {
    const { prompt, tools, toolsCtx, facts } = input;
    const staffCallReason = toolsCtx.staffCallReason ?? null;
    const result = await generateText({
      model: this.models.instance(SYSTEM_AI_MODEL),
      // Two system messages, deliberately split: the static prompt carries the cache breakpoint, and
      // the dynamic block sits after it, so its churn never invalidates the cached prefix.
      system: [
        {
          role: 'system' as const,
          content: prompt.staticPrompt,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' as const } },
          },
        },
        { role: 'system' as const, content: prompt.dynamicPrompt },
      ],
      messages: prompt.history,
      tools,
      stopWhen: ({ steps }) =>
        stepCountIs(MAX_TOOL_STEPS)({ steps }) ||
        Boolean(toolsCtx.didSendMessage),
      prepareStep: () => {
        const allowedNow = getAllowedToolNames(
          toolsCtx.conversationState,
          toolsCtx.conversationStatus === 'escalated',
          toolsCtx.staffCallReason ?? staffCallReason,
          Boolean(prompt.activeStaffInstruction),
        );
        return {
          activeTools: applyFactGuards(allowedNow, facts).filter(
            (n) => n in tools,
          ) as Array<keyof typeof tools>,
        };
      },
      abortSignal: input.signal,
      ...buildGenerationParams(SYSTEM_AI_MODEL, {
        temperature: 0,
        maxTokens: SYSTEM_AI_MAX_TOKENS,
      }),
    });
    return {
      text: result.text,
      steps: result.steps.length,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cachedInputTokens: result.usage.inputTokenDetails.cacheReadTokens,
    };
  }
}
