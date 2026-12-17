import { GROQ_FREE_LIMITS, GROQ_WHISPER_USD_PER_HOUR } from '../../../integrations/audio/groq-plan.rules.js';
import type { ProviderCost } from '../costs.dto.js';
import {
  budgetPicture,
  CLAUDE_CATEGORY_LABELS,
  dailySeries,
  failureMessage,
  formatCount,
  modelName,
  monthStart,
  nextMonthStart,
  rateOf,
  usageState,
  WHATSAPP_CATEGORY_LABELS,
  WHATSAPP_FREE_SERVICE_MESSAGES,
  type CostLine,
  type MonthClock,
} from '../costs.rules.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface SnapshotView {
  currency: string;
  lines: CostLine[];
  syncedAt: Date | null;
  errorCode: string | null;
}

export interface CardContext {
  month: string;
  clock: MonthClock;
  studioCurrency: string;
  usdRate: number;
  now: Date;
}

/** A voice note Groq transcribed: when, and how long. */
export interface VoiceUse {
  at: Date;
  durationMs: number;
}

const CLAUDE_ORDER = ['output', 'input', 'cache_write', 'cache_read', 'tools'];
const WHATSAPP_ORDER = ['service', 'utility', 'marketing', 'authentication', 'other'];
/** WhatsApp lines shown even when nothing of the kind was sent, so "none" is visible. */
const WHATSAPP_ALWAYS = new Set(['service', 'utility', 'marketing']);

function empty(provider: ProviderCost['provider'], status: ProviderCost['status'], budget: number): ProviderCost {
  return {
    provider,
    status,
    estimated: false,
    syncedAt: null,
    error: null,
    amount: 0,
    budget: budget > 0 ? budget : null,
    forecast: 0,
    budgetState: 'none',
    overSince: null,
    projectedOverOn: null,
    lines: [],
    allowances: [],
    daily: [],
  };
}

/** The studio-currency amount of every line of a snapshot, or null for a currency without a rate. */
export function convertedLines(snapshot: SnapshotView, ctx: Pick<CardContext, 'studioCurrency' | 'usdRate'>): CostLine[] | null {
  const rate = rateOf(snapshot.currency, ctx.studioCurrency, ctx.usdRate);
  if (rate === null) return null;
  return snapshot.lines.map((l) => ({ ...l, amount: l.amount * rate }));
}

/** The Claude or WhatsApp card from the stored figures of the month. */
export function billedCard(
  provider: 'claude' | 'whatsapp',
  configured: boolean,
  snapshot: SnapshotView | null,
  budget: number,
  ctx: CardContext,
): ProviderCost {
  if (!configured) return empty(provider, 'not_configured', budget);
  if (!snapshot) return empty(provider, 'pending', budget);
  const lines = convertedLines(snapshot, ctx);
  if (!lines)
    return {
      ...empty(provider, 'failed', budget),
      error: { code: 'currency', message: failureMessage(provider, 'currency') },
    };
  const amount = Math.round(lines.reduce((sum, l) => sum + l.amount, 0));
  const daily = dailySeries(
    lines.map((l) => ({ day: l.day, amount: l.amount, volume: provider === 'whatsapp' ? l.volume : 0 })),
    ctx.clock,
  );
  const picture = budgetPicture(amount, budget, daily, ctx.clock, ctx.month);
  const errorCode = snapshot.errorCode as 'unauthorized' | 'failed' | null;
  return {
    provider,
    status: errorCode ? 'failed' : 'ok',
    estimated: false,
    syncedAt: snapshot.syncedAt?.toISOString() ?? null,
    error: errorCode ? { code: errorCode, message: failureMessage(provider, errorCode) } : null,
    amount,
    budget: budget > 0 ? budget : null,
    forecast: picture.forecast,
    budgetState: picture.state,
    overSince: picture.overSince,
    projectedOverOn: picture.projectedOverOn,
    lines: provider === 'claude' ? claudeRows(lines) : whatsappRows(lines),
    allowances: provider === 'whatsapp' ? whatsappAllowances(lines, ctx) : [],
    daily,
  };
}

function claudeRows(lines: CostLine[]): ProviderCost['lines'] {
  return CLAUDE_ORDER.flatMap((key) => {
    const of = lines.filter((l) => l.category === key);
    if (of.length === 0) return [];
    const byModel = new Map<string, number>();
    for (const l of of) if (l.model) byModel.set(l.model, (byModel.get(l.model) ?? 0) + l.amount);
    const models = [...byModel.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([m]) => modelName(m));
    return [
      {
        key,
        label: CLAUDE_CATEGORY_LABELS[key],
        detail: models.length ? models.join(' · ') : null,
        amount: Math.round(of.reduce((s, l) => s + l.amount, 0)),
      },
    ];
  });
}

function whatsappRows(lines: CostLine[]): ProviderCost['lines'] {
  return WHATSAPP_ORDER.flatMap((key) => {
    const of = lines.filter((l) => l.category === key);
    const sent = of.reduce((s, l) => s + l.volume, 0);
    if (sent === 0 && !WHATSAPP_ALWAYS.has(key)) return [];
    const free = of.filter((l) => l.free).reduce((s, l) => s + l.volume, 0);
    const detail =
      sent === 0 ? null : `${formatCount(sent)} הודעות${free > 0 && free < sent ? ` · ${formatCount(free)} בחינם` : free === sent ? ' · בחינם' : ''}`;
    return [
      {
        key,
        label: WHATSAPP_CATEGORY_LABELS[key],
        detail,
        amount: sent === 0 ? null : Math.round(of.reduce((s, l) => s + l.amount, 0)),
      },
    ];
  });
}

function whatsappAllowances(lines: CostLine[], ctx: CardContext): ProviderCost['allowances'] {
  const used = lines.filter((l) => l.category === 'service').reduce((s, l) => s + l.volume, 0);
  return [
    {
      key: 'free_service',
      label: 'הודעות שירות בחינם',
      used,
      limit: WHATSAPP_FREE_SERVICE_MESSAGES,
      unit: 'messages',
      state: usageState(used, WHATSAPP_FREE_SERVICE_MESSAGES),
      resetsAt: ctx.clock.today === null ? null : nextMonthStart(ctx.month).toISOString(),
    },
  ];
}

/**
 * The Groq card, computed from the voice notes it transcribed: Groq has no billing API. On the free plan the price is 0
 * and the card shows the plan's limits instead; on the paid plan the price is the audio length at Groq's list price.
 */
export function groqCard(configured: boolean, uses: VoiceUse[], paidPlan: boolean, ctx: CardContext): ProviderCost {
  if (!configured) return { ...empty('groq', 'not_configured', 0), estimated: true };
  const from = monthStart(ctx.month).getTime();
  const to = nextMonthStart(ctx.month).getTime();
  const inMonth = uses.filter((u) => u.at.getTime() >= from && u.at.getTime() < to);
  const priceOf = (ms: number) => (paidPlan ? (ms / HOUR_MS) * GROQ_WHISPER_USD_PER_HOUR * ctx.usdRate : 0);
  const totalMs = inMonth.reduce((s, u) => s + u.durationMs, 0);
  const amount = Math.round(priceOf(totalMs));
  const daily = dailySeries(
    inMonth.map((u) => ({
      day: u.at.getUTCDate(),
      amount: priceOf(u.durationMs),
      volume: Math.round(u.durationMs / 1000),
    })),
    ctx.clock,
  );
  const picture = budgetPicture(amount, 0, daily, ctx.clock, ctx.month);
  const minutes = Math.round(totalMs / 60_000);
  return {
    provider: 'groq',
    status: 'ok',
    estimated: true,
    syncedAt: ctx.now.toISOString(),
    error: null,
    amount,
    budget: null,
    forecast: picture.forecast,
    budgetState: 'none',
    overSince: null,
    projectedOverOn: null,
    lines: [
      {
        key: 'voice_notes',
        label: 'הודעות קוליות שתומללו',
        detail: inMonth.length ? `${formatCount(inMonth.length)} הודעות · ${formatCount(minutes)} דקות` : null,
        amount: inMonth.length ? amount : null,
      },
    ],
    allowances: !paidPlan && ctx.clock.today !== null ? groqAllowances(uses, ctx.now) : [],
    daily,
  };
}

/** The free plan's three limits that voice notes can reach: audio seconds in the last hour and today, requests today. */
function groqAllowances(uses: VoiceUse[], now: Date): ProviderCost['allowances'] {
  const t = now.getTime();
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const seconds = (list: VoiceUse[]) => Math.round(list.reduce((s, u) => s + u.durationMs, 0) / 1000);
  const lastHour = uses.filter((u) => u.at.getTime() > t - HOUR_MS && u.at.getTime() <= t);
  const today = uses.filter((u) => u.at.getTime() >= dayStart && u.at.getTime() <= t);
  const midnight = new Date(dayStart + DAY_MS).toISOString();
  const hourSeconds = seconds(lastHour);
  const daySeconds = seconds(today);
  return [
    {
      key: 'audio_hour',
      label: 'אודיו בשעה האחרונה',
      used: hourSeconds,
      limit: GROQ_FREE_LIMITS.audioSecondsPerHour,
      unit: 'seconds',
      state: usageState(hourSeconds, GROQ_FREE_LIMITS.audioSecondsPerHour),
      resetsAt: null,
    },
    {
      key: 'audio_day',
      label: 'אודיו היום',
      used: daySeconds,
      limit: GROQ_FREE_LIMITS.audioSecondsPerDay,
      unit: 'seconds',
      state: usageState(daySeconds, GROQ_FREE_LIMITS.audioSecondsPerDay),
      resetsAt: midnight,
    },
    {
      key: 'requests_day',
      label: 'בקשות היום',
      used: today.length,
      limit: GROQ_FREE_LIMITS.requestsPerDay,
      unit: 'requests',
      state: usageState(today.length, GROQ_FREE_LIMITS.requestsPerDay),
      resetsAt: midnight,
    },
  ];
}
