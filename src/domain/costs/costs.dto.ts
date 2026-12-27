import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const usageState = z.enum(['ok', 'warn', 'over']);

export const costLineDtoSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** A second line under the label: the model, the number of messages or minutes. */
  detail: z.string().nullable(),
  /** In the studio currency; null when nothing of the kind was sent this month. */
  amount: z.number().int().nullable(),
});

export const allowanceSchema = z.object({
  key: z.string(),
  label: z.string(),
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  unit: z.enum(['messages', 'seconds', 'requests']),
  state: usageState,
  /** When the count starts again; null for a window that rolls (the last hour). */
  resetsAt: z.iso.datetime().nullable(),
});

export const dailyPointSchema = z.object({
  day: z.number().int().min(1).max(31),
  /** In the studio currency, to the agora. */
  amount: z.number(),
  /** Audio seconds for Groq, messages for WhatsApp, model calls for the bot. */
  volume: z.number().int(),
});

export const providerCostSchema = z.object({
  /** `google`: what the customer bot's language models cost, most of it Google's Gemini. */
  provider: z.enum(['google', 'whatsapp', 'groq']),
  /** `pending`: never fetched yet. `failed`: the last fetch failed; what was fetched before is still shown. */
  status: z.enum(['ok', 'not_configured', 'pending', 'failed']),
  /** Computed by the server rather than read from the provider's bill (Google, Groq). */
  estimated: z.boolean(),
  syncedAt: z.iso.datetime().nullable(),
  error: z
    .object({ code: z.enum(['unauthorized', 'failed', 'currency']), message: z.string() })
    .nullable(),
  amount: z.number().int(),
  /** Null without a budget (or for Groq, which has none). */
  budget: z.number().int().nullable(),
  forecast: z.number().int(),
  budgetState: z.enum(['none', 'ok', 'warn', 'over']),
  overSince: z.iso.date().nullable(),
  projectedOverOn: z.iso.date().nullable(),
  lines: z.array(costLineDtoSchema),
  allowances: z.array(allowanceSchema),
  daily: z.array(dailyPointSchema),
});

export const costSettingsSchema = z.object({
  /** Monthly ceilings in the studio currency; 0 means none. */
  botBudget: z.number().int().min(0).max(1_000_000),
  whatsappBudget: z.number().int().min(0).max(1_000_000),
  /** Studio currency per US dollar: the one used when [usdRateAuto] is off, or no public source answers. */
  usdRate: z.number().positive().max(10_000),
  /** Take the rate from the Bank of Israel (or the ECB) every day. */
  usdRateAuto: z.boolean(),
  groqPaidPlan: z.boolean(),
});

export const exchangeRateSchema = z.object({
  /** Studio currency per US dollar, as used for this page. */
  value: z.number().positive(),
  /** `boi`: Bank of Israel representative rate. `ecb`: European Central Bank (Frankfurter). `manual`: the saved rate. */
  source: z.enum(['boi', 'ecb', 'manual']),
  /** The day the source published it; null for the saved rate. */
  date: z.iso.date().nullable(),
});

export const costsMonthSchema = z.object({
  month: z.string().regex(MONTH),
  currency: z.string(),
  daysInMonth: z.number().int(),
  /** Today's day of the month while it runs, else null. */
  today: z.number().int().nullable(),
  elapsedDays: z.number(),
  total: z.object({
    amount: z.number().int(),
    budget: z.number().int().nullable(),
    forecast: z.number().int(),
    budgetState: z.enum(['none', 'ok', 'warn', 'over']),
    /** The previous month up to the same day, while this one runs; null otherwise. */
    previousToDate: z.number().int().nullable(),
  }),
  /** Google, WhatsApp, Groq, in that order. */
  providers: z.array(providerCostSchema),
  /** The dollar rate behind every converted figure; null when the studio currency is the dollar. */
  exchangeRate: exchangeRateSchema.nullable(),
  settings: costSettingsSchema,
});

export const costsQuerySchema = z.object({
  /** `YYYY-MM`; the current month when left out. */
  month: z.string().regex(MONTH, 'חודש בפורמט YYYY-MM').optional(),
});

export type ProviderCost = z.infer<typeof providerCostSchema>;
export type CostsMonth = z.infer<typeof costsMonthSchema>;
export type CostSettings = z.infer<typeof costSettingsSchema>;
export type ExchangeRate = z.infer<typeof exchangeRateSchema>;

export class CostsMonthDto extends createZodDto(costsMonthSchema) {}
export class CostSettingsDto extends createZodDto(costSettingsSchema) {}
export class CostsQueryDto extends createZodDto(costsQuerySchema) {}
