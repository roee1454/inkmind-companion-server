import { Injectable } from '@nestjs/common';
import { generateText } from 'ai';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import {
  SYSTEM_AI_MAX_TOKENS,
  SYSTEM_AI_MODEL,
} from '../../../integrations/anthropic/defaults.js';
import { buildGenerationParams } from '../../../integrations/anthropic/generation-params.js';
import type {
  ActiveAgentPoliciesDto,
  TestAiConnectionDto,
  TestAiConnectionResultDto,
} from './status.dto.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import { StudioAgentConfigService } from '../config/config.service.js';

/** What the settings screen shows about the bot: the policies it follows now, and whether the model answers. */
@Injectable()
export class AgentStatusService {
  constructor(
    private readonly config: StudioAgentConfigService,
    private readonly models: ModelProvider,
  ) {}

  /** The studio policies exactly as the bot reads them on its next turn. */
  async activePolicies(): Promise<ActiveAgentPoliciesDto> {
    const config = await this.config.get();
    const custom = config.ironRules.customInstructions;
    const rules = custom
      ? custom
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
      : [];
    return {
      studioName: config.studio.name,
      healthDeclaration: {
        formUrl: config.healthDeclaration.formUrl,
        validityMonths: config.healthDeclaration.validityMonths,
        validityText: config.healthDeclaration.validitySummaryHebrew,
        isConfigured: Boolean(config.healthDeclaration.formUrl),
      },
      cancellation: {
        cutoffHours: config.cancellation.cutoffHours,
        summaryText: config.cancellation.summaryHebrew,
      },
      deposit: {
        required: config.deposit.required,
        defaultAmount: config.deposit.defaultAmount,
        hasInstructions: Boolean(config.deposit.paymentInstructions),
        paymentInstructions: config.deposit.paymentInstructions,
      },
      reviewLink: config.reviewLink,
      ironRules: { count: rules.length, customInstructions: custom },
    };
  }

  /** A cheap live call with the system model, with the values the form currently holds (saved or not). */
  async testConnection(
    dto: TestAiConnectionDto,
  ): Promise<TestAiConnectionResultDto> {
    try {
      const result = await generateText({
        model: this.models.instance(SYSTEM_AI_MODEL),
        messages: [{ role: 'user', content: 'ענה במילה אחת בלבד: תקין' }],
        ...buildGenerationParams(SYSTEM_AI_MODEL, {
          temperature: dto.temperature,
          maxTokens: dto.maxTokens ?? SYSTEM_AI_MAX_TOKENS,
        }),
      });
      return { sample: result.text.trim() };
    } catch (error) {
      throw domainError(
        502,
        'ai_connection_failed',
        `בדיקת החיבור נכשלה: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
