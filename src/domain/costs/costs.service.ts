import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CostProvider, CostSnapshot, Settings } from '../../generated/prisma/client.js';
import { UsdRateClient } from '../../integrations/fx/usd-rate.client.js';
import type { Env } from '../../platform/config/env.schema.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { billedCard, convertedLines, groqCard, type CardContext, type VoiceUse } from './cards/cards.rules.js';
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
import { CostsSyncService } from './sync/sync.service.js';

const BILLED: CostProvider[] = ['claude', 'whatsapp'];

/**
 * The costs page (BC-074): one month of Claude, WhatsApp and Groq in the studio currency, against the budgets, ready to
 * draw. Claude and WhatsApp come from the stored figures, refreshed when they are older than an hour; Groq is computed
 * from the voice notes it transcribed, on every read.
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
  ) {}

  /** The month's page. Figures never fetched are fetched before answering; old ones are refreshed in the background. */
  async month(month: string | undefined, now = new Date()): Promise<CostsMonth> {
    const m = this.checkedMonth(month, now);
    const months = this.monthsOf(m, now);
    const stored = await this.sync.snapshots(months);
    const waits: Promise<void>[] = [];
    for (const provider of BILLED) {
      if (!this.sync.configured(provider)) continue;
      for (const mm of months) {
        const snapshot = stored.find((s) => s.provider === provider && s.month === mm) ?? null;
        if (!isStale(snapshot, mm, now)) continue;
        const job = this.sync.sync(provider, mm, now);
        if (snapshot) job.catch((e: unknown) => this.logger.error(`costs refresh failed: ${String(e)}`));
        else waits.push(job);
      }
    }
    await Promise.all(waits);
    return this.build(m, waits.length ? await this.sync.snapshots(months) : stored, now);
  }

  /** Fetches the month again now, whatever the age of its figures, and answers with the new page. */
  async refresh(month: string | undefined, now = new Date()): Promise<CostsMonth> {
    const m = this.checkedMonth(month, now);
    const months = this.monthsOf(m, now);
    await Promise.all(
      BILLED.filter((p) => this.sync.configured(p)).flatMap((p) => months.map((mm) => this.sync.sync(p, mm, now))),
    );
    return this.build(m, await this.sync.snapshots(months), now);
  }

  async updateSettings(input: CostSettings): Promise<CostSettings> {
    const row = await this.settings.update({
      costBudgetClaude: input.claudeBudget,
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
    const view = (provider: CostProvider, m: string) => {
      const s = snapshots.find((x) => x.provider === provider && x.month === m);
      return s ? { currency: s.currency, lines: this.sync.linesOf(s), syncedAt: s.syncedAt, errorCode: s.errorCode } : null;
    };
    const uses = await this.voiceUses(month, clock.today !== null);
    const groqConfigured = Boolean(this.config.get('GROQ_API_KEY', { infer: true }));
    const providers = [
      billedCard('claude', this.sync.configured('claude'), view('claude', month), settings.claudeBudget, ctx),
      billedCard('whatsapp', this.sync.configured('whatsapp'), view('whatsapp', month), settings.whatsappBudget, ctx),
      groqCard(groqConfigured, uses, settings.groqPaidPlan, ctx),
    ];

    const amount = providers.reduce((s, p) => s + p.amount, 0);
    const budget = settings.claudeBudget + settings.whatsappBudget;
    const daily = dailySeries(
      providers.flatMap((p) => p.daily.map((d) => ({ day: d.day, amount: d.amount, volume: 0 }))),
      clock,
    );
    const picture = budgetPicture(amount, budget, daily, clock, month);

    let previousToDate: number | null = null;
    if (clock.today !== null) {
      const prev = previousMonth(month);
      const upTo = clock.today;
      let sum = 0;
      for (const provider of BILLED) {
        const v = view(provider, prev);
        const lines = v ? convertedLines(v, ctx) : null;
        if (lines) sum += lines.filter((l) => l.day <= upTo).reduce((s, l) => s + l.amount, 0);
      }
      const prevGroq = groqCard(groqConfigured, uses, settings.groqPaidPlan, {
        ...ctx,
        month: prev,
        clock: monthClock(prev, now),
      });
      sum += prevGroq.daily.filter((d) => d.day <= upTo).reduce((s, d) => s + d.amount, 0);
      previousToDate = Math.round(sum);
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
    claudeBudget: row.costBudgetClaude,
    whatsappBudget: row.costBudgetWhatsapp,
    usdRate: Number(row.costUsdRate),
    usdRateAuto: row.costUsdRateAuto,
    groqPaidPlan: row.groqPaidPlan,
  };
}
