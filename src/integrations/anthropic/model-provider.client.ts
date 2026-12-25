import { createAnthropic } from '@ai-sdk/anthropic';
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from 'ai';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { INTERPRETER_AI_MODEL, PHRASER_AI_MODEL, TRANSLATOR_AI_MODEL } from './defaults.js';
import type { Env } from '../../platform/config/env.schema.js';
import { payerMiddleware } from './model-payer.client.js';
import { SpendCap } from './spend-cap.client.js';

/**
 * The language models behind the customer bot. A class of its own so tests substitute scripted models and
 * never call Anthropic.
 */
@Injectable()
export class ModelProvider {
  private provider: ReturnType<typeof createAnthropic> | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly cap: SpendCap,
  ) {}

  /** The model that reads a customer's message for the booking engine (flows/booking-engine/interpret). */
  interpreter(): LanguageModel {
    return this.instance(INTERPRETER_AI_MODEL);
  }

  /** The model that reads what staff and the customer settled while staff answered (BC-084). */
  catchUp(): LanguageModel {
    return this.instance(INTERPRETER_AI_MODEL);
  }

  /** The model that phrases the booking engine's replies from the facts it is given (flows/booking-engine/reply). */
  phraser(): LanguageModel {
    return this.instance(PHRASER_AI_MODEL);
  }

  /** The model that puts a final Hebrew reply into English for a customer who writes English (B-58). */
  translator(): LanguageModel {
    return this.instance(TRANSLATOR_AI_MODEL);
  }

  instance(model: string): LanguageModel {
    this.provider ??= createAnthropic({
      apiKey: this.config.get('ANTHROPIC_API_KEY', { infer: true }) ?? '',
    });
    const base = this.provider(model);
    const cap = this.cap.middleware(model);
    const middleware: LanguageModelMiddleware[] = [...(cap ? [cap] : []), ...(this.config.get('SIMULATION_TOKEN', { infer: true }) ? [payerMiddleware(model)] : [])];
    return middleware.length ? wrapLanguageModel({ model: base, middleware }) : base;
  }
}
