import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LanguageModelMiddleware } from 'ai';
import { Redis } from 'ioredis';
import type { Env } from '../../platform/config/env.schema.js';
import { costForBudgetUsd } from './pricing.rules.js';

/** The Redis key that holds what the model has cost so far; deleting it starts a new budget. */
export const SPEND_KEY = 'model-spend:usd';

export class ModelBudgetExceededError extends Error {
  constructor(spent: number, budget: number) {
    super(`model budget reached: $${spent.toFixed(4)} of $${budget}`);
  }
}

interface Usage {
  inputTokens: { total: number | undefined; cacheRead: number | undefined; cacheWrite: number | undefined };
  outputTokens: { total: number | undefined };
}

/**
 * A hard ceiling on what the language model costs (MODEL_BUDGET_USD), shared by every instance of the API through
 * Redis. Every call is refused once the total reaches the budget, and also when the total cannot be read: with a
 * budget set, a call that cannot be counted is not made.
 */
@Injectable()
export class SpendCap implements OnModuleDestroy {
  private readonly logger = new Logger(SpendCap.name);
  private redis: Redis | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  budget(): number | undefined {
    return this.config.get('MODEL_BUDGET_USD', { infer: true });
  }

  /** The middleware that checks before and counts after each call, or null when no budget is set. */
  middleware(modelId: string): LanguageModelMiddleware | null {
    const budget = this.budget();
    if (budget === undefined) return null;
    return {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        await this.check(budget);
        const result = await doGenerate();
        await this.add(modelId, result.usage as Usage, budget);
        return result;
      },
      wrapStream: async ({ doStream }) => {
        await this.check(budget);
        const { stream, ...rest } = await doStream();
        const count = (usage: Usage) => this.add(modelId, usage, budget);
        const counted = stream.pipeThrough(
          new TransformStream({
            async transform(part, controller) {
              if (part.type === 'finish') await count(part.usage as Usage);
              controller.enqueue(part);
            },
          }),
        );
        return { stream: counted, ...rest };
      },
    };
  }

  protected connection(): Pick<Redis, 'get' | 'incrbyfloat'> {
    this.redis ??= new Redis(this.config.get('REDIS_URL', { infer: true }), { maxRetriesPerRequest: 1 });
    return this.redis;
  }

  async spent(): Promise<number> {
    return Number((await this.connection().get(SPEND_KEY)) ?? 0);
  }

  private async check(budget: number): Promise<void> {
    const spent = await this.spent();
    if (spent >= budget) {
      this.logger.error(`model call refused: $${spent.toFixed(4)} of $${budget} spent`);
      throw new ModelBudgetExceededError(spent, budget);
    }
  }

  private async add(modelId: string, usage: Usage, budget: number): Promise<void> {
    const cost = costForBudgetUsd(modelId, {
      inputTokens: usage.inputTokens.total,
      cacheReadTokens: usage.inputTokens.cacheRead,
      cacheWriteTokens: usage.inputTokens.cacheWrite,
      outputTokens: usage.outputTokens.total,
    });
    const total = Number(await this.connection().incrbyfloat(SPEND_KEY, cost));
    this.logger.log(`model-spend model=${modelId} call=$${cost.toFixed(5)} total=$${total.toFixed(4)} budget=$${budget}`);
  }

  onModuleDestroy(): void {
    this.redis?.disconnect();
  }
}
