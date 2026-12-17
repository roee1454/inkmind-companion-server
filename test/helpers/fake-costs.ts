import type { AnthropicDailyCost } from '../../src/integrations/anthropic/cost-report.client.js';
import type { UsdRate } from '../../src/integrations/fx/usd-rate.parse.js';
import type { PricingReport } from '../../src/integrations/whatsapp/pricing-analytics.client.js';

/** Anthropic's cost report, Meta's pricing analytics and the public dollar rate without the network: what they answer, and how often asked. */
export class FakeCostSources {
  claudeConfigured = true;
  claude: AnthropicDailyCost[] = [];
  claudeError: Error | null = null;
  whatsapp: PricingReport = { currency: 'USD', points: [] };
  whatsappError: Error | null = null;
  /** Null: no public source answers, so the saved rate is used. */
  usdRate: UsdRate | null = null;
  calls = { claude: 0, whatsapp: 0 };

  readonly anthropicClient = {
    isConfigured: () => this.claudeConfigured,
    dailyCosts: async (): Promise<AnthropicDailyCost[]> => {
      this.calls.claude++;
      if (this.claudeError) throw this.claudeError;
      return this.claude;
    },
  };

  readonly pricingClient = {
    daily: async (): Promise<PricingReport> => {
      this.calls.whatsapp++;
      if (this.whatsappError) throw this.whatsappError;
      return this.whatsapp;
    },
  };

  readonly rateClient = {
    latest: async (): Promise<UsdRate | null> => this.usdRate,
  };

  reset(): void {
    this.claudeConfigured = true;
    this.claude = [];
    this.claudeError = null;
    this.whatsapp = { currency: 'USD', points: [] };
    this.whatsappError = null;
    this.usdRate = null;
    this.calls = { claude: 0, whatsapp: 0 };
  }
}
