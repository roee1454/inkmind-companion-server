import { Injectable, Logger } from '@nestjs/common';
import type { LanguageModelMiddleware } from 'ai';
import { costForBudgetUsd } from './pricing.rules.js';

/** One finished model call: what it used, and what that costs at the list price of the moment. */
export interface MeteredCall {
  model: string;
  inputTokens: number;
  /** Of `inputTokens`, those read from the provider's cache. */
  cacheReadTokens: number;
  /** Of `inputTokens`, those written to it. */
  cacheWriteTokens: number;
  /** Thinking included: both providers bill it as output. */
  outputTokens: number;
  usd: number;
}

/**
 * Tells one listener about every model call (BC-196). Google has no route that says what a project spent, so the costs
 * page counts the calls itself. A listener that fails is logged and never stops the bot's reply.
 */
@Injectable()
export class ModelMeter {
  private readonly logger = new Logger(ModelMeter.name);
  private listener: ((call: MeteredCall) => Promise<void>) | null = null;

  onCall(listener: (call: MeteredCall) => Promise<void>): void {
    this.listener = listener;
  }

  /** Nothing streams today; a streamed call would pass uncounted. */
  middleware(model: string): LanguageModelMiddleware {
    return {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate();
        const { inputTokens: input, outputTokens: output } = result.usage;
        const usd = costForBudgetUsd(model, {
          inputTokens: input.total,
          cacheReadTokens: input.cacheRead,
          cacheWriteTokens: input.cacheWrite,
          outputTokens: output.total,
        });
        void this.listener?.({
          model,
          inputTokens: input.total ?? 0,
          cacheReadTokens: input.cacheRead ?? 0,
          cacheWriteTokens: input.cacheWrite ?? 0,
          outputTokens: output.total ?? 0,
          usd,
        }).catch((e: unknown) => this.logger.error(`model call not counted model=${model}: ${String(e)}`));
        return result;
      },
    };
  }
}
