import { Injectable } from '@nestjs/common';
import { WhatsAppApiError } from './whatsapp.client.js';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

export interface PricingAccount {
  accessToken: string;
  businessAccountId: string;
  graphUrl?: string;
}

/** One day of one pricing category and type, as Meta bills it. */
export interface PricingDataPoint {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  /** `SERVICE`, `UTILITY`, `MARKETING`, `MARKETING_LITE`, `AUTHENTICATION`, `AUTHENTICATION_INTERNATIONAL`, `REFERRAL_CONVERSION`. */
  category: string;
  /** `REGULAR`, `FREE_CUSTOMER_SERVICE`, `FREE_ENTRY_POINT`. */
  pricingType: string;
  volume: number;
  /** In the account's currency; Meta calls it approximate. */
  cost: number;
}

export interface PricingReport {
  /** The WhatsApp Business Account's billing currency (`USD`, `ILS`...). */
  currency: string;
  points: PricingDataPoint[];
}

interface GraphPricing {
  currency?: string;
  pricing_analytics?: {
    data?: {
      data_points?: {
        start: number;
        pricing_category?: string;
        pricing_type?: string;
        volume?: number;
        cost?: number;
      }[];
    }[];
  };
}

/**
 * What WhatsApp messages cost (`pricing_analytics` of the WhatsApp Business Account). A class of its own so tests
 * replace it and never call Meta.
 */
@Injectable()
export class WhatsAppPricingClient {
  async daily(account: PricingAccount, from: Date, to: Date): Promise<PricingReport> {
    const start = Math.floor(from.getTime() / 1000);
    const end = Math.floor(to.getTime() / 1000);
    const field =
      `pricing_analytics.start(${start}).end(${end}).granularity(DAILY)` +
      '.metric_types(["COST","VOLUME"]).dimensions(["PRICING_CATEGORY","PRICING_TYPE"])';
    const url = `${account.graphUrl ?? GRAPH_BASE}/${account.businessAccountId}?fields=currency,${encodeURIComponent(field)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${account.accessToken}` } });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; type?: string } };
      throw new WhatsAppApiError(
        body.error?.message ?? `Graph API HTTP ${res.status}`,
        body.error?.code ?? null,
        body.error?.type ?? null,
        res.status,
      );
    }
    const json = (await res.json()) as GraphPricing;
    const points: PricingDataPoint[] = [];
    for (const block of json.pricing_analytics?.data ?? []) {
      for (const p of block.data_points ?? []) {
        points.push({
          day: new Date(p.start * 1000).toISOString().slice(0, 10),
          category: p.pricing_category ?? 'UNKNOWN',
          pricingType: p.pricing_type ?? 'REGULAR',
          volume: p.volume ?? 0,
          cost: p.cost ?? 0,
        });
      }
    }
    return { currency: json.currency ?? 'USD', points };
  }
}
