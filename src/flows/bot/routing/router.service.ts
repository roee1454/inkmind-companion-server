import { Injectable, Logger } from '@nestjs/common';
import { generateText } from 'ai';
import {
  ROUTER_AI_MODEL,
  SIMPLE_TURN_AI_MODEL,
  SYSTEM_AI_MODEL,
} from '../../../integrations/anthropic/defaults.js';
import { estimateCostUsd } from '../../../integrations/anthropic/pricing.rules.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import {
  ROUTER_SYSTEM_PROMPT,
  buildRouterInput,
  forcedComplexReason,
  parseRoute,
  type Route,
} from './routing.rules.js';

const ROUTER_TIMEOUT_MS = 4_000;

export interface RoutingDecision {
  route: Route;
  /** The model that answers the turn. */
  model: string;
  /** Why: the classifier, a forced rule or a failure. */
  reason: string;
  /** What the classifier call cost, in USD (0 when it did not run). */
  costUsd: number;
}

/** Picks the model for a turn: a cheap one for a greeting or a plain question, the strong one otherwise. */
@Injectable()
export class BotRouter {
  private readonly logger = new Logger(BotRouter.name);

  constructor(private readonly models: ModelProvider) {}

  async route(
    input: Parameters<typeof forcedComplexReason>[0],
    signal: AbortSignal,
  ): Promise<RoutingDecision> {
    const forced = forcedComplexReason(input);
    if (forced) return this.complex(forced, 0);
    try {
      const result = await generateText({
        model: this.models.instance(ROUTER_AI_MODEL),
        system: ROUTER_SYSTEM_PROMPT,
        prompt: buildRouterInput(input.messages, input.state),
        maxOutputTokens: 8,
        abortSignal: AbortSignal.any([
          signal,
          AbortSignal.timeout(ROUTER_TIMEOUT_MS),
        ]),
      });
      const costUsd =
        estimateCostUsd(ROUTER_AI_MODEL, {
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          cacheReadTokens: result.usage.inputTokenDetails.cacheReadTokens,
          cacheWriteTokens: result.usage.inputTokenDetails.cacheWriteTokens,
        }) ?? 0;
      const route = parseRoute(result.text);
      return {
        route,
        model: route === 'simple' ? SIMPLE_TURN_AI_MODEL : SYSTEM_AI_MODEL,
        reason: 'classifier',
        costUsd,
      };
    } catch (error) {
      if (signal.aborted) throw error;
      this.logger.warn(
        `router failed, using the strong model: ${String(error)}`,
      );
      return this.complex('router_failed', 0);
    }
  }

  private complex(reason: string, costUsd: number): RoutingDecision {
    return { route: 'complex', model: SYSTEM_AI_MODEL, reason, costUsd };
  }
}
