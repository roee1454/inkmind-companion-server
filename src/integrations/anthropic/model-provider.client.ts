import { createAnthropic } from '@ai-sdk/anthropic';
import type { LanguageModel } from 'ai';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';

/**
 * The language model behind the bot and the assistant. A class of its own so tests substitute a scripted
 * model and never call Anthropic.
 */
@Injectable()
export class ModelProvider {
  private provider: ReturnType<typeof createAnthropic> | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  instance(model: string): LanguageModel {
    this.provider ??= createAnthropic({
      apiKey: this.config.get('ANTHROPIC_API_KEY', { infer: true }) ?? '',
    });
    return this.provider(model);
  }
}
