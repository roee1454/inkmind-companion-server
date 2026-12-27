import type { UsdRate } from '../../src/integrations/fx/usd-rate.parse.js';
import type { PricingReport } from '../../src/integrations/whatsapp/pricing-analytics.client.js';

/** Meta's pricing analytics and the public dollar rate without the network: what they answer, and how often asked. */
export class FakeCostSources {
  whatsapp: PricingReport = { currency: 'USD', points: [] };
  whatsappError: Error | null = null;
  /** Null: no public source answers, so the saved rate is used. */
  usdRate: UsdRate | null = null;
  calls = { whatsapp: 0 };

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
    this.whatsapp = { currency: 'USD', points: [] };
    this.whatsappError = null;
    this.usdRate = null;
    this.calls = { whatsapp: 0 };
  }
}
