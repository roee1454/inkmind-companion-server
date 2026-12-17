import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';

const ADMIN_API = 'https://api.anthropic.com/v1/organizations';

export class AnthropicAdminError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = 'AnthropicAdminError';
  }
}

/** One cost of one UTC day, in USD. */
export interface AnthropicDailyCost {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  usd: number;
  /** `tokens`, `web_search`, `code_execution`... */
  costType: string;
  /** `uncached_input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation.ephemeral_1h_input_tokens`... null for tools. */
  tokenType: string | null;
  model: string | null;
}

interface CostReportPage {
  data?: {
    starting_at: string;
    results?: {
      amount?: string;
      currency?: string;
      cost_type?: string | null;
      token_type?: string | null;
      model?: string | null;
    }[];
  }[];
  has_more?: boolean;
  next_page?: string | null;
}

/**
 * The organization's cost report (Anthropic Admin API, `GET /v1/organizations/cost_report`). It needs an Admin key
 * (`sk-ant-admin01-...`) of a Console organization; an ordinary API key is refused. A class of its own so tests replace it.
 */
@Injectable()
export class AnthropicCostClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('ANTHROPIC_ADMIN_KEY', { infer: true }));
  }

  /** Every cost between `from` and `to` (UTC days), grouped by model and token type. */
  async dailyCosts(from: Date, to: Date): Promise<AnthropicDailyCost[]> {
    const key = this.config.get('ANTHROPIC_ADMIN_KEY', { infer: true }) ?? '';
    const rows: AnthropicDailyCost[] = [];
    let page: string | null = null;
    // A month is at most 31 one-day buckets, the largest page; the loop is for a report that pages anyway.
    for (let i = 0; i < 10; i++) {
      const query = new URLSearchParams({
        starting_at: from.toISOString(),
        ending_at: to.toISOString(),
        bucket_width: '1d',
        limit: '31',
      });
      query.append('group_by[]', 'description');
      if (page) query.set('page', page);
      const res = await fetch(`${ADMIN_API}/cost_report?${query}`, {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new AnthropicAdminError(body.error?.message ?? `Anthropic Admin API HTTP ${res.status}`, res.status);
      }
      const json = (await res.json()) as CostReportPage;
      for (const bucket of json.data ?? []) {
        for (const r of bucket.results ?? []) {
          // `amount` is in cents, as a decimal string.
          const cents = Number(r.amount ?? 0);
          if (!Number.isFinite(cents) || cents === 0) continue;
          rows.push({
            day: bucket.starting_at.slice(0, 10),
            usd: cents / 100,
            costType: r.cost_type ?? 'tokens',
            tokenType: r.token_type ?? null,
            model: r.model ?? null,
          });
        }
      }
      if (!json.has_more || !json.next_page) break;
      page = json.next_page;
    }
    return rows;
  }
}
