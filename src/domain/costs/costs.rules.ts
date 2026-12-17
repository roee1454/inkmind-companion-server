import { z } from 'zod';

const DAY_MS = 86_400_000;

/** One provider's cost on one UTC day for one category, in the provider's own currency. */
export const costLineSchema = z.object({
  day: z.number().int().min(1).max(31),
  category: z.string(),
  amount: z.number(),
  /** Messages for WhatsApp; 0 where the provider reports no count. */
  volume: z.number().int().nonnegative(),
  /** Claude's model id; null elsewhere. */
  model: z.string().nullable(),
  /** A WhatsApp message Meta did not charge for (free service, free entry point). */
  free: z.boolean(),
});
export const costLinesSchema = z.array(costLineSchema);
export type CostLine = z.infer<typeof costLineSchema>;

export type BudgetState = 'none' | 'ok' | 'warn' | 'over';
export type UsageState = 'ok' | 'warn' | 'over';

/** A share of a ceiling from which the page warns. */
export const WARN_SHARE = 0.8;

/** WhatsApp service messages each phone number sends free each month (Meta pricing since 2026-10-01). */
export const WHATSAPP_FREE_SERVICE_MESSAGES = 1_000;

// --- The calendar -------------------------------------------------------------------------------------------------

/** `YYYY-MM` of a UTC instant. */
export const monthOf = (at: Date): string => at.toISOString().slice(0, 7);

export function monthStart(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
}

export function nextMonthStart(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1));
}

export const previousMonth = (month: string): string => monthOf(new Date(monthStart(month).getTime() - DAY_MS));

export interface MonthClock {
  daysInMonth: number;
  /** Today's day of the month while the month runs; null for a month that ended. */
  today: number | null;
  /** How much of the month has passed, in days (fractional while it runs). */
  elapsedDays: number;
}

/** Where `now` stands in `month`. A month that has not begun is refused by the DTO, not here. */
export function monthClock(month: string, now: Date): MonthClock {
  const start = monthStart(month).getTime();
  const end = nextMonthStart(month).getTime();
  const daysInMonth = Math.round((end - start) / DAY_MS);
  const t = now.getTime();
  if (t >= end) return { daysInMonth, today: null, elapsedDays: daysInMonth };
  const elapsed = Math.max((t - start) / DAY_MS, 0);
  return { daysInMonth, today: Math.floor(elapsed) + 1, elapsedDays: elapsed };
}

/** `YYYY-MM-DD` of day `day` of `month`. */
export const dateOf = (month: string, day: number): string => `${month}-${String(day).padStart(2, '0')}`;

/**
 * Whether stored figures should be fetched again. Figures of a month settle two days after it ends (Anthropic and
 * Meta both report with a delay); after that one fetch is final. Before, a success is kept for an hour and a failure
 * for a quarter of an hour.
 */
export function isStale(
  snapshot: { syncedAt: Date | null; attemptedAt: Date; errorCode: string | null } | null,
  month: string,
  now: Date,
): boolean {
  if (!snapshot) return true;
  const settledAt = nextMonthStart(month).getTime() + 2 * DAY_MS;
  if (snapshot.syncedAt && snapshot.syncedAt.getTime() >= settledAt) return false;
  const wait = snapshot.errorCode ? 15 * 60_000 : 60 * 60_000;
  return now.getTime() - snapshot.attemptedAt.getTime() >= wait;
}

// --- From the providers' reports to lines ---------------------------------------------------------------------------

const dayIn = (isoDay: string, month: string): number | null =>
  isoDay.startsWith(month) ? Number(isoDay.slice(8, 10)) : null;

/** The categories of the Claude card, from Anthropic's `token_type` and `cost_type`. */
export function claudeCategory(costType: string, tokenType: string | null): string {
  if (costType !== 'tokens' || !tokenType) return 'tools';
  if (tokenType === 'output_tokens') return 'output';
  if (tokenType === 'cache_read_input_tokens') return 'cache_read';
  if (tokenType.startsWith('cache_creation')) return 'cache_write';
  return 'input';
}

export function claudeLines(
  rows: { day: string; usd: number; costType: string; tokenType: string | null; model: string | null }[],
  month: string,
): CostLine[] {
  const merged = new Map<string, CostLine>();
  for (const r of rows) {
    const day = dayIn(r.day, month);
    if (day === null) continue;
    const category = claudeCategory(r.costType, r.tokenType);
    const key = `${day}|${category}|${r.model ?? ''}`;
    const line = merged.get(key) ?? { day, category, amount: 0, volume: 0, model: r.model, free: false };
    line.amount += r.usd;
    merged.set(key, line);
  }
  return [...merged.values()];
}

/** The categories of the WhatsApp card, from Meta's `pricing_category`. */
export function whatsappCategory(pricingCategory: string): string {
  if (pricingCategory === 'SERVICE') return 'service';
  if (pricingCategory === 'UTILITY') return 'utility';
  if (pricingCategory.startsWith('MARKETING')) return 'marketing';
  if (pricingCategory.startsWith('AUTHENTICATION')) return 'authentication';
  return 'other';
}

export function whatsappLines(
  points: { day: string; category: string; pricingType: string; volume: number; cost: number }[],
  month: string,
): CostLine[] {
  const lines: CostLine[] = [];
  for (const p of points) {
    const day = dayIn(p.day, month);
    if (day === null) continue;
    lines.push({
      day,
      category: whatsappCategory(p.category),
      amount: p.cost,
      volume: Math.round(p.volume),
      model: null,
      free: p.pricingType !== 'REGULAR',
    });
  }
  return lines;
}

// --- Money ----------------------------------------------------------------------------------------------------------

/** How many units of the studio currency one unit of `currency` is, or null for a currency the page cannot convert. */
export function rateOf(currency: string, studioCurrency: string, usdRate: number): number | null {
  if (currency === studioCurrency) return 1;
  if (currency === 'USD') return usdRate;
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface DailyPoint {
  day: number;
  /** In the studio currency, to the agora: a bar of the chart. */
  amount: number;
  /** Audio seconds for Groq, messages for WhatsApp, 0 for Claude. */
  volume: number;
}

/** One entry per day of the month that has begun, every day present (zero when nothing was spent). */
export function dailySeries(
  entries: { day: number; amount: number; volume: number }[],
  clock: MonthClock,
): DailyPoint[] {
  const last = clock.today ?? clock.daysInMonth;
  const days: DailyPoint[] = Array.from({ length: last }, (_, i) => ({ day: i + 1, amount: 0, volume: 0 }));
  for (const e of entries) {
    const d = days[e.day - 1];
    if (!d) continue;
    d.amount += e.amount;
    d.volume += e.volume;
  }
  return days.map((d) => ({ ...d, amount: round2(d.amount) }));
}

// --- Budgets --------------------------------------------------------------------------------------------------------

export interface BudgetPicture {
  forecast: number;
  state: BudgetState;
  /** The day the month's spending passed the budget. */
  overSince: string | null;
  /** The day it will pass at the month's pace so far, while it runs and has not. */
  projectedOverOn: string | null;
}

/**
 * The month against its budget. The forecast is the month's pace so far carried to its end; a finished month's
 * forecast is what it cost. `budget` 0 means none.
 */
export function budgetPicture(
  amount: number,
  budget: number,
  daily: DailyPoint[],
  clock: MonthClock,
  month: string,
): BudgetPicture {
  const running = clock.today !== null && clock.elapsedDays > 0;
  const forecast = running ? Math.round((amount / clock.elapsedDays) * clock.daysInMonth) : Math.round(amount);
  if (budget <= 0) return { forecast, state: 'none', overSince: null, projectedOverOn: null };
  let total = 0;
  let overSince: string | null = null;
  for (const d of daily) {
    total += d.amount;
    if (total > budget) {
      overSince = dateOf(month, d.day);
      break;
    }
  }
  if (amount > budget) return { forecast, state: 'over', overSince, projectedOverOn: null };
  let projectedOverOn: string | null = null;
  if (running && forecast > budget && amount > 0) {
    const day = Math.ceil(budget / (amount / clock.elapsedDays));
    if (day <= clock.daysInMonth) projectedOverOn = dateOf(month, Math.max(day, clock.today ?? 1));
  }
  const state = forecast > budget || amount >= budget * WARN_SHARE ? 'warn' : 'ok';
  return { forecast, state, overSince: null, projectedOverOn };
}

export function usageState(used: number, limit: number): UsageState {
  if (used > limit) return 'over';
  return used >= limit * WARN_SHARE ? 'warn' : 'ok';
}

// --- Words ----------------------------------------------------------------------------------------------------------

/** `claude-sonnet-5-5` -> `Sonnet 5.5`. */
export function modelName(id: string): string {
  const parts = id.replace(/^claude-/, '').split('-');
  const family = parts.find((p) => !/^\d+$/.test(p)) ?? parts[0];
  const version = parts.filter((p) => /^\d+$/.test(p) && p.length < 4).join('.');
  const name = family.charAt(0).toUpperCase() + family.slice(1);
  return version ? `${name} ${version}` : name;
}

export const CLAUDE_CATEGORY_LABELS: Record<string, string> = {
  output: 'טוקני פלט',
  input: 'טוקני קלט',
  cache_write: 'כתיבה ל-cache',
  cache_read: 'קריאה מ-cache',
  tools: 'כלים',
};

export const WHATSAPP_CATEGORY_LABELS: Record<string, string> = {
  service: 'הודעות שירות',
  utility: 'הודעות Utility',
  marketing: 'הודעות שיווק',
  authentication: 'הודעות אימות',
  other: 'אחר',
};

export const formatCount = (n: number): string => Math.round(n).toLocaleString('en-US');

/** The Hebrew line under a failed fetch, from the stored code. */
export function failureMessage(provider: 'claude' | 'whatsapp', code: string): string {
  const name = provider === 'claude' ? 'Anthropic' : 'Meta';
  if (code === 'unauthorized')
    return provider === 'claude' ? 'מפתח ה-Admin של Anthropic נדחה. צריך מפתח חדש.' : 'Meta דחתה את הגישה. צריך לחדש את הטוקן של WhatsApp.';
  if (code === 'currency') return `${name} מחייבת במטבע שאין לו שער בהגדרות.`;
  return `לא הצלחנו למשוך נתונים מ-${name}. ננסה שוב בעוד רבע שעה.`;
}
