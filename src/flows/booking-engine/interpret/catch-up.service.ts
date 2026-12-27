import { Injectable, Logger } from '@nestjs/common';
import { generateText, Output } from 'ai';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import { systemWithBase } from '../prompts/base.rules.js';
import { CATCH_UP_PROMPT } from '../prompts/prompts.loader.js';
import {
  buildCatchUpInput,
  catchUpSchema,
  checkCatchUp,
  NOTHING_CAUGHT,
  type CaughtUp,
} from './catch-up.rules.js';
import type { ChatLine } from './interpretation.rules.js';

const CATCH_UP_TIMEOUT_MS = 15_000;

/**
 * BC-084: reads what was settled while staff answered the customer, as facts with the words they came from. Never
 * throws: a failure finds nothing, and the turn goes on as it would have.
 */
@Injectable()
export class CatchUpService {
  private readonly logger = new Logger(CatchUpService.name);

  constructor(private readonly models: ModelProvider) {}

  async read(
    lines: readonly ChatLine[],
    request: readonly string[],
    nowLabel: string,
    system: { context: string | null; base: string },
    calendar: readonly string[],
  ): Promise<CaughtUp> {
    try {
      const result = await generateText({
        model: this.models.catchUp(),
        system: systemWithBase(CATCH_UP_PROMPT, system.context, system.base),
        prompt: buildCatchUpInput(lines, request, nowLabel, calendar),
        output: Output.object({ schema: catchUpSchema }),
        providerOptions: { anthropic: { effort: 'low' } },
        abortSignal: AbortSignal.timeout(CATCH_UP_TIMEOUT_MS),
      });
      return checkCatchUp(result.output, lines);
    } catch (error) {
      this.logger.warn(`catch-up reading failed: ${String(error)}`);
      return checkCatchUp(NOTHING_CAUGHT, lines);
    }
  }
}
