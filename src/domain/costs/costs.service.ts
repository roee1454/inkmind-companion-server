import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CostSnapshot, ModelUsage, Settings } from '../../generated/prisma/client.js';
import { UsdRateClient } from '../../integrations/fx/usd-rate.client.js';
import type { Env } from '../../platform/config/env.schema.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { botCard, convertedLines, groqCard, whatsappCard, type CardContext, type VoiceUse } from './cards/cards.rules.js';
import type { CostSettings, CostsMonth, ExchangeRate } from './costs.dto.js';
import {
  budgetPicture,
  dailySeries,
  isStale,
  monthClock,
  monthOf,
  monthStart,
  nextMonthStart,
  previousMonth,
} from './costs.rules.js';
import { ModelUsageService } from './model-usage/model-usage.service.js';
import { CostsSyncService } from './sync/sync.service.js';

/**
 * The costs page (BC-074): one month of the bot's models, WhatsApp and Groq in the studio currency, against the budgets, ready to
 * draw. WhatsApp comes from the stored figures, refreshed when they are older than an hour; the bot's models are
 * computed from the calls it made, and Groq from the voice notes it transcribed, on every read.
 */
@Injectable()
export class CostsService {
  private readonly logger = new Logger(CostsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sync: CostsSyncService,
    private readonly config: ConfigService<Env, true>,
    private readonly rates: UsdRateClient,
    private readonly usage: ModelUsageService,
  ) {}

  /** The month's page. Figures never fetched are fetched before answering; old ones are refreshed in the background. */
  async month(month: string | undefined, now = new Date()): Promise<CostsMonth> {
    const m = this.checkedMonth(month, now);
    const months = this.monthsOf(m, now);
    const stored = await this.sync.snapshots(months);
    const waits: Promise<void>[] = [];
    for (const mm of this.sync.configured() ? months : []) {
      const snapshot = stored.find((s) => s.month === mm) ?? null;
      if (!isStale(snapshot, mm, now)) continue;
      const job = this.sync.sync('whatsapp', mm, now);
      if (snapshot) job.catch((e: unknown) => this.logger.error(`costs refresh failed: ${String(e)}`));
      else waits.push(job);
    }
    await Promise.all(waits);
    return this.build(m, waits.length ? await this.sync.snapshots(months) : stored, now);
  }

  /** Fetches the month again now, whatever the age of its figures, and answers with the new page. */
  async refresh(month: string | undefined, now = new Date()): Promise<CostsMonth> {
    const m = this.checkedMonth(month, now);
    const months = this.monthsOf(m, now);
    if (this.sync.configured()) await Promise.all(months.map((mm) => this.sync.sync('whatsapp', mm, now)));
    return this.build(m, await this.sync.snapshots(months), now);
  }

  async updateSettings(input: CostSettings): Promise<CostSettings> {
    const row = await this.settings.update({
      costBudgetBot: input.botBudget,
      costBudgetWhatsapp: input.whatsappBudget,
      costUsdRate: input.usdRate,
      costUsdRateAuto: input.usdRateAuto,
      groqPaidPlan: input.groqPaidPlan,
    });
    return settingsOf(row);
  }

  private checkedMonth(month: string | undefined, now: Date): string {
    const m = month ?? monthOf(now);
    if (monthStart(m).getTime() > now.getTime()) throw domainError('cost_month_in_future');
    return m;
  }

  /** The month, and while it runs the one before (for "so far, against last month"). */
  private monthsOf(month: string, now: Date): string[] {
    return monthClock(month, now).today === null ? [month] : [month, previousMonth(month)];
  }

  private async build(month: string, snapshots: CostSnapshot[], now: Date): Promise<CostsMonth> {
    const row = await this.settings.get();
    const settings = settingsOf(row);
    const clock = monthClock(month, now);
    const exchangeRate = await this.exchangeRate(row.currency, settings);
    const ctx: CardContext = { month, clock, studioCurrency: row.currency, usdRate: exchangeRate?.value ?? 1, now };
    const view = (m: string) => {
      const s = snapshots.find((x) => x.month === m);
      return s ? { currency: s.currency, lines: this.sync.linesOf(s), syncedAt: s.syncedAt, errorCode: s.errorCode } : null;
    };
    const uses = await this.voiceUses(month, clock.today !== null);
    const calls = await this.modelDays(month, clock.today !== null);
    const botConfigured = Boolean(this.config.get('GEMINI_API_KEY', { infer: true }));
    const groqConfigured = Boolean(this.config.get('GROQ_API_KEY', { infer: true }));
    const providers = [
      botCard(botConfigured, calls, settings.botBudget, ctx),
      whatsappCard(this.sync.configured(), view(month), settings.whatsappBudget, ctx),
      groqCard(groqConfigured, uses, settings.groqPaidPlan, ctx),
    ];

    const amount = providers.reduce((s, p) => s + p.amount, 0);
    const budget = settings.botBudget + settings.whatsappBudget;
    const daily = dailySeries(
      providers.flatMap((p) => p.daily.map((d) => ({ day: d.day, amount: d.amount, volume: 0 }))),
      clock,
    );
    const picture = budgetPicture(amount, budget, daily, clock, month);

    let previousToDate: number | null = null;
    if (clock.today !== null) {
      const prev = previousMonth(month);
      const upTo = clock.today;
      const v = view(prev);
      const prevCtx = { ...ctx, month: prev, clock: monthClock(prev, now) };
      const days = [
        ...((v && convertedLines(v, ctx)) ?? []),
        ...botCard(botConfigured, calls, 0, prevCtx).daily,
        ...groqCard(groqConfigured, uses, settings.groqPaidPlan, prevCtx).daily,
      ];
      previousToDate = Math.round(days.filter((d) => d.day <= upTo).reduce((s, d) => s + d.amount, 0));
    }

    return {
      month,
      currency: row.currency,
      daysInMonth: clock.daysInMonth,
      today: clock.today,
      elapsedDays: Math.round(clock.elapsedDays * 100) / 100,
      total: {
        amount,
        budget: budget > 0 ? budget : null,
        forecast: picture.forecast,
        budgetState: picture.state,
        previousToDate,
      },
      providers,
      exchangeRate,
      settings,
    };
  }

  /**
   * The dollar rate for the page: today's public rate when the studio asked for it and a source answered, else the
   * saved one. Every month uses today's rate, so a past month's shekels move a little with the dollar.
   */
  private async exchangeRate(currency: string, settings: CostSettings): Promise<ExchangeRate | null> {
    if (currency.toUpperCase() === 'USD') return null;
    const live = settings.usdRateAuto ? await this.rates.latest(currency) : null;
    if (live) return { value: live.rate, source: live.source, date: live.date };
    return { value: settings.usdRate, source: 'manual', date: null };
  }

  /** The bot's model calls in the month, and in the month before while it runs. */
  private modelDays(month: string, withPrevious: boolean): Promise<ModelUsage[]> {
    return this.usage.between(monthStart(withPrevious ? previousMonth(month) : month), nextMonthStart(month));
  }

  /** The voice notes Groq transcribed in the month, and in the month before while it runs. */
  private async voiceUses(month: string, withPrevious: boolean): Promise<VoiceUse[]> {
    const from = monthStart(withPrevious ? previousMonth(month) : month);
    const to = nextMonthStart(month);
    const rows = await this.prisma.message.findMany({
      where: {
        type: 'audio',
        transcript: { not: null },
        audioDurationMs: { not: null },
        timestamp: { gte: from, lt: to },
      },
      select: { timestamp: true, audioDurationMs: true },
    });
    return rows.map((r) => ({ at: r.timestamp, durationMs: r.audioDurationMs! }));
  }
}

function settingsOf(row: Settings): CostSettings {
  return {
    botBudget: row.costBudgetBot,
    whatsappBudget: row.costBudgetWhatsapp,
    usdRate: Number(row.costUsdRate),
    usdRateAuto: row.costUsdRateAuto,
    groqPaidPlan: row.groqPaidPlan,
  };
}
