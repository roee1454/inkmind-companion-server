import type { AnthropicDailyCost } from '../../src/integrations/anthropic/cost-report.client.js';
import type { PricingReport } from '../../src/integrations/whatsapp/pricing-analytics.client.js';

/** Anthropic's cost report and Meta's pricing analytics without the network: what they answer, and how often asked. */
export class FakeCostSources {
  claudeConfigured = true;
  claude: AnthropicDailyCost[] = [];
  claudeError: Error | null = null;
  whatsapp: PricingReport = { currency: 'USD', points: [] };
  whatsappError: Error | null = null;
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

  reset(): void {
    this.claudeConfigured = true;
    this.claude = [];
    this.claudeError = null;
    this.whatsapp = { currency: 'USD', points: [] };
    this.whatsappError = null;
    this.calls = { claude: 0, whatsapp: 0 };
  }
}
