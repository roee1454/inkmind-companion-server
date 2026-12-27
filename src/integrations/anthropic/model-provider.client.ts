import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from 'ai';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { INTERPRETER_AI_MODEL, PHRASER_AI_MODEL, TRANSLATOR_AI_MODEL } from './defaults.js';
import type { Env } from '../../platform/config/env.schema.js';
import { ModelMeter } from './model-meter.client.js';
import { payerMiddleware } from './model-payer.client.js';
import { SpendCap } from './spend-cap.client.js';

/**
 * The language models behind the customer bot. A class of its own so tests substitute scripted models and
 * never call Anthropic or Google.
 */
@Injectable()
export class ModelProvider {
  private claude: ReturnType<typeof createAnthropic> | null = null;
  private gemini: ReturnType<typeof createGoogle> | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly cap: SpendCap,
    private readonly meter: ModelMeter,
  ) {}

  /** The model that reads a customer's message for the booking engine (flows/booking-engine/interpret). */
  interpreter(): LanguageModel {
    return this.instance(INTERPRETER_AI_MODEL);
  }

  /** The model that reads what staff and the customer settled while staff answered (BC-084). */
  catchUp(): LanguageModel {
    return this.instance(INTERPRETER_AI_MODEL);
  }

  /** The model that reads, around an appointment's hour, whether the customer is late (BC-187). */
  late(): LanguageModel {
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

  private instance(model: string): LanguageModel {
    const base = model.startsWith('gemini-') ? this.google()(model) : this.anthropic()(model);
    const cap = this.cap.middleware(model);
    const middleware: LanguageModelMiddleware[] = [
      ...(cap ? [cap] : []),
      ...(this.config.get('SIMULATION_TOKEN', { infer: true }) ? [payerMiddleware(model)] : []),
      this.meter.middleware(model),
    ];
    return wrapLanguageModel({ model: base, middleware });
  }

  private anthropic(): ReturnType<typeof createAnthropic> {
    return (this.claude ??= createAnthropic({ apiKey: this.config.get('ANTHROPIC_API_KEY', { infer: true }) ?? '' }));
  }

  private google(): ReturnType<typeof createGoogle> {
    const baseURL = this.config.get('GEMINI_BASE_URL', { infer: true });
    return (this.gemini ??= createGoogle({ apiKey: this.config.get('GEMINI_API_KEY', { infer: true }) ?? '', ...(baseURL ? { baseURL } : {}) }));
  }
}
