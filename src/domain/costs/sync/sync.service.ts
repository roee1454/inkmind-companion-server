import { Injectable, Logger } from '@nestjs/common';
import type { CostProvider, CostSnapshot } from '../../../generated/prisma/client.js';
import { AnthropicAdminError, AnthropicCostClient } from '../../../integrations/anthropic/cost-report.client.js';
import { WhatsAppPricingClient } from '../../../integrations/whatsapp/pricing-analytics.client.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { WhatsAppConfig } from '../../whatsapp/whatsapp-config.service.js';
import {
  claudeLines,
  costLinesSchema,
  monthStart,
  nextMonthStart,
  whatsappLines,
  type CostLine,
} from '../costs.rules.js';

/** Graph's "the access token is invalid or expired". */
const GRAPH_TOKEN_INVALID = 190;

/**
 * Fetches a month's figures from Anthropic and Meta and keeps the last ones in `cost_snapshots`. A failed fetch keeps
 * the figures fetched before and records why, so the page shows the old numbers marked as old.
 */
@Injectable()
export class CostsSyncService {
  private readonly logger = new Logger(CostsSyncService.name);
  /** One fetch per provider and month at a time: a second caller waits for the first. */
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly anthropic: AnthropicCostClient,
    private readonly pricing: WhatsAppPricingClient,
    private readonly whatsapp: WhatsAppConfig,
  ) {}

  configured(provider: CostProvider): boolean {
    if (provider === 'claude') return this.anthropic.isConfigured();
    const s = this.whatsapp.settings();
    return Boolean(s?.accessToken && s.businessAccountId);
  }

  snapshots(months: string[]): Promise<CostSnapshot[]> {
    return this.prisma.costSnapshot.findMany({ where: { month: { in: months } } });
  }

  /** The stored lines, read through their schema. */
  linesOf(snapshot: CostSnapshot): CostLine[] {
    return costLinesSchema.parse(snapshot.lines);
  }

  sync(provider: CostProvider, month: string, now = new Date()): Promise<void> {
    const key = `${provider}:${month}`;
    const running = this.running.get(key);
    if (running) return running;
    const job = this.fetchAndStore(provider, month, now).finally(() => this.running.delete(key));
    this.running.set(key, job);
    return job;
  }

  private async fetchAndStore(provider: CostProvider, month: string, now: Date): Promise<void> {
    try {
      const { currency, lines } = await this.fetch(provider, month, now);
      const data = { currency, lines: costLinesSchema.parse(lines), syncedAt: now, attemptedAt: now, errorCode: null, errorMessage: null };
      await this.prisma.costSnapshot.upsert({
        where: { provider_month: { provider, month } },
        create: { provider, month, ...data },
        update: data,
      });
    } catch (error) {
      const code = isUnauthorized(error) ? 'unauthorized' : 'failed';
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`costs: ${provider} ${month} not fetched (${code}): ${message}`);
      await this.prisma.costSnapshot.upsert({
        where: { provider_month: { provider, month } },
        create: { provider, month, attemptedAt: now, errorCode: code, errorMessage: message.slice(0, 500) },
        update: { attemptedAt: now, errorCode: code, errorMessage: message.slice(0, 500) },
      });
    }
  }

  private async fetch(provider: CostProvider, month: string, now: Date): Promise<{ currency: string; lines: CostLine[] }> {
    const from = monthStart(month);
    const to = nextMonthStart(month);
    if (provider === 'claude') {
      return { currency: 'USD', lines: claudeLines(await this.anthropic.dailyCosts(from, to), month) };
    }
    const s = this.whatsapp.settings();
    const report = await this.pricing.daily(
      { accessToken: s?.accessToken ?? '', businessAccountId: s?.businessAccountId ?? '', graphUrl: this.whatsapp.graphUrl() },
      from,
      // Meta reports up to the moment asked; a later end adds nothing.
      new Date(Math.min(to.getTime(), now.getTime())),
    );
    return { currency: report.currency, lines: whatsappLines(report.points, month) };
  }
}

function isUnauthorized(error: unknown): boolean {
  if (error instanceof AnthropicAdminError) return error.httpStatus === 401 || error.httpStatus === 403;
  if (error instanceof WhatsAppApiError)
    return error.httpStatus === 401 || error.httpStatus === 403 || error.code === GRAPH_TOKEN_INVALID;
  return false;
}
