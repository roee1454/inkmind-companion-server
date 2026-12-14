import { createAnthropic } from '@ai-sdk/anthropic';
import { wrapLanguageModel, type LanguageModel } from 'ai';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ROUTER_AI_MODEL, SIMPLE_TURN_AI_MODEL } from './defaults.js';
import type { Env } from '../../platform/config/env.schema.js';
import { SpendCap } from './spend-cap.client.js';

/**
 * The language model behind the bot and the assistant. A class of its own so tests substitute a scripted
 * model and never call Anthropic.
 */
@Injectable()
export class ModelProvider {
  private provider: ReturnType<typeof createAnthropic> | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly cap: SpendCap,
  ) {}

  /** The cheap classifier model; a method of its own so a test can script it apart from the answering model. */
  router(): LanguageModel {
    return this.instance(ROUTER_AI_MODEL);
  }

  /** The model that reads a customer's message for the booking engine (flows/booking-engine/interpret). */
  interpreter(): LanguageModel {
    return this.instance(ROUTER_AI_MODEL);
  }

  /** The model that phrases the booking engine's replies from the facts it is given (flows/booking-engine/reply). */
  phraser(): LanguageModel {
    return this.instance(SIMPLE_TURN_AI_MODEL);
  }

  instance(model: string): LanguageModel {
    this.provider ??= createAnthropic({
      apiKey: this.config.get('ANTHROPIC_API_KEY', { infer: true }) ?? '',
    });
    const base = this.provider(model);
    const cap = this.cap.middleware(model);
    return cap ? wrapLanguageModel({ model: base, middleware: cap }) : base;
  }
}
