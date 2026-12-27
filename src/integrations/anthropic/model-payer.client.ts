import { AsyncLocalStorage } from 'node:async_hooks';
import { Logger } from '@nestjs/common';
import type { LanguageModelMiddleware } from 'ai';
import { costForBudgetUsd, mostUsd } from './pricing.rules.js';

/** Who pays for the model calls of a piece of work, when that is not the studio itself (BC-091). */
export interface ModelPayer {
  /** Sets aside the most a call can cost, before it is made. False when it cannot be paid: the call is not made. */
  reserve(usd: number): Promise<boolean>;
  /** The call ended: what it cost, in place of what was set aside. A call that failed is never settled, so it counts in full. */
  settle(reservedUsd: number, usd: number): Promise<void>;
}

export class ModelCallNotPaidError extends Error {
  constructor() {
    super('model call refused: the simulation run is over');
  }
}

const logger = new Logger('ModelPayer');
const current = new AsyncLocalStorage<ModelPayer | null>();

/** Every model call made inside `work`, however deep, is paid by `payer`; null is the studio, with no limit here. */
export function payingWith<T>(payer: ModelPayer | null, work: () => Promise<T>): Promise<T> {
  return current.run(payer, work);
}

/** Asks the payer before each call and tells them after it what the call cost. */
export function payerMiddleware(modelId: string): LanguageModelMiddleware {
  const reserve = async (prompt: unknown) => {
    const payer = current.getStore();
    if (payer === undefined) logger.warn(`a model call with no payer declared model=${modelId}`);
    if (!payer) return null;
    const usd = mostUsd(modelId, Buffer.byteLength(JSON.stringify(prompt)));
    if (!(await payer.reserve(usd))) throw new ModelCallNotPaidError();
    return { payer, usd };
  };
  return {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate, params }) => {
      const reserved = await reserve(params);
      const result = await doGenerate();
      const { inputTokens: input, outputTokens: output } = result.usage;
      await reserved?.payer.settle(
        reserved.usd,
        costForBudgetUsd(modelId, { inputTokens: input.total, cacheReadTokens: input.cacheRead, cacheWriteTokens: input.cacheWrite, outputTokens: output.total }),
      );
      return result;
    },
    // Nothing streams today; a stream would count at the most it can cost.
    wrapStream: async ({ doStream, params }) => {
      await reserve(params);
      return doStream();
    },
  };
}
