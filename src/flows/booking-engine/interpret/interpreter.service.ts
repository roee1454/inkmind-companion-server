import { Injectable, Logger } from '@nestjs/common';
import { generateText, Output } from 'ai';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import {
  buildInterpreterInput,
  INTERPRETER_SYSTEM_PROMPT,
  interpretationSchema,
  NOT_UNDERSTOOD,
  type InterpreterContext,
  type Interpretation,
} from './interpretation.rules.js';

const INTERPRETER_TIMEOUT_MS = 8_000;

/** Turns a customer's message into an `Interpretation` with the cheap model. Never throws: a failure is "not understood". */
@Injectable()
export class InterpreterService {
  private readonly logger = new Logger(InterpreterService.name);

  constructor(private readonly models: ModelProvider) {}

  async interpret(message: string, ctx: InterpreterContext): Promise<Interpretation> {
    try {
      const result = await generateText({
        model: this.models.interpreter(),
        system: INTERPRETER_SYSTEM_PROMPT,
        prompt: buildInterpreterInput(message, ctx),
        output: Output.object({ schema: interpretationSchema }),
        abortSignal: AbortSignal.timeout(INTERPRETER_TIMEOUT_MS),
      });
      return result.output;
    } catch (error) {
      this.logger.warn(`interpreter failed: ${String(error)}`);
      return NOT_UNDERSTOOD;
    }
  }
}
