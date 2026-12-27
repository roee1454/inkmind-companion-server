import { Injectable, Logger } from '@nestjs/common';
import { generateText, isStepCount, Output, type ToolSet } from 'ai';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import { systemWithBase } from '../prompts/base.rules.js';
import { INTERPRETER_PROMPT } from '../prompts/prompts.loader.js';
import { buildInterpreterInput, interpretationSchema, NOT_UNDERSTOOD, type InterpreterContext, type Interpretation } from './interpretation.rules.js';

/** A reading with the conversation in it takes longer than the bare message did; a slow answer is still better than none. */
const INTERPRETER_TIMEOUT_MS = 15_000;
/** With the calendar to check (BC-095) the reading may take a second look. */
const CHECKING_TIMEOUT_MS = 25_000;
/** A check, a corrected check, and then the answer. */
const MAX_STEPS = 3;
/** One retry on a timeout or a bad answer before "not understood" (a customer message is never dropped for a hiccup). */
const ATTEMPTS = 2;

/** Turns a customer's message into an `Interpretation`. Never throws: a failure is "not understood". */
@Injectable()
export class InterpreterService {
  private readonly logger = new Logger(InterpreterService.name);

  constructor(private readonly models: ModelProvider) {}

  async interpret(message: string, ctx: InterpreterContext, tools?: ToolSet): Promise<Interpretation> {
    const prompt = buildInterpreterInput(message, ctx);
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const result = await generateText({
          model: this.models.interpreter(),
          // The instructions and the studio's context are the same every turn: cached for an hour, so a turn pays for the conversation only.
          system: systemWithBase(INTERPRETER_PROMPT, ctx.studioContext, ctx.base),
          prompt,
          output: Output.object({ schema: interpretationSchema }),
          providerOptions: { anthropic: { effort: 'low' } },
          // The last step has no tools, so it can only answer.
          ...(tools && { tools, stopWhen: isStepCount(MAX_STEPS), prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { activeTools: [] } : {}) }),
          abortSignal: AbortSignal.timeout(tools ? CHECKING_TIMEOUT_MS : INTERPRETER_TIMEOUT_MS),
        });
        return result.output;
      } catch (error) {
        this.logger.warn(`interpreter failed (attempt ${attempt}): ${String(error)}`);
      }
    }
    return NOT_UNDERSTOOD;
  }
}
