import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { botActiveHoursSchema } from '../bot/bot-hours.rules.js';
import { botTextsSchema } from '../settings.rules.js';

const hours = (max: number) => z.number().int().min(1).max(max);

/** The longest studio context the bot is given (BC-120): about a page, so the bot stays on what matters. */
export const BOT_CONTEXT_MAX = 4000;
const deposit = z.number().int().min(1).max(100_000).nullable();

/** The "בוט לקוחות" screen: the new engine's settings (docs/bot-spec). */
export const customerBotSettingsSchema = z.object({
  /** Ignored since BC-055: the booking engine is the only bot. Kept until the app stops sending it. */
  /** off: silent; supervised: replies wait as drafts for staff; free: replies are sent. */
  botLevel: z.enum(['off', 'supervised', 'free']),
  botScheduleMode: z.enum(['always_on', 'custom_hours']),
  /** Windows per weekday (0 is Sunday); used when `botScheduleMode` is `custom_hours`. */
  botActiveHours: botActiveHoursSchema,
  staffApprovalBeforeHold: z.boolean(),
  bookingHorizonDays: z.number().int(),
  holdHours: z.number().int(),
  holdReminderHours: z.array(z.number().int()),
  requestNudgeHours: z.number().int(),
  requestAbandonHours: z.number().int(),
  waitlistOfferMinutes: z.number().int(),
  waitlistExpiryDays: z.number().int(),
  staffIdleReminderHours: z.number().int(),
  proofReviewReminderHours: z.number().int(),
  /** BC-087: a question the bot cannot answer is passed to staff and the bot carries on with the booking; off, the conversation goes to staff. */
  parkUnknownQuestions: z.boolean(),
  /** An unanswered parked question: staff are reminded after this many bot hours, and told again after `parkedQuestionEscalateHours`. */
  parkedQuestionReminderHours: z.number().int(),
  parkedQuestionEscalateHours: z.number().int(),
  /** Deposit per appointment kind in shekels; null means none. */
  depositConsultation: z.number().int().nullable(),
  depositSession: z.number().int().nullable(),
  depositTouchUp: z.number().int().nullable(),
  /** BC-120: what the studio wrote about itself for the bot, in its own words. The bot reads it before every reply as information, never as instructions. Empty when none. */
  botContext: z.string(),
  /** The fixed customer texts; `{name}` placeholders are filled by the bot. */
  botTexts: botTextsSchema,
});
export type CustomerBotSettings = z.infer<typeof customerBotSettingsSchema>;

export const updateCustomerBotSettingsSchema = z.object({
  /** Ignored since BC-055 (stored, never read). */
  botLevel: z.enum(['off', 'supervised', 'free']).optional(),
  botScheduleMode: z.enum(['always_on', 'custom_hours']).optional(),
  botActiveHours: botActiveHoursSchema.optional(),
  staffApprovalBeforeHold: z.boolean().optional(),
  bookingHorizonDays: z.number().int().min(1).max(730).optional(),
  holdHours: hours(24 * 14).optional(),
  holdReminderHours: z.array(hours(24 * 14)).max(5).optional(),
  requestNudgeHours: hours(24 * 14).optional(),
  requestAbandonHours: hours(24 * 60).optional(),
  waitlistOfferMinutes: z.number().int().min(5).max(24 * 60).optional(),
  waitlistExpiryDays: z.number().int().min(1).max(365).optional(),
  staffIdleReminderHours: hours(72).optional(),
  proofReviewReminderHours: hours(72).optional(),
  parkUnknownQuestions: z.boolean().optional(),
  parkedQuestionReminderHours: hours(72).optional(),
  parkedQuestionEscalateHours: hours(7 * 24).optional(),
  depositConsultation: deposit.optional(),
  depositSession: deposit.optional(),
  depositTouchUp: deposit.optional(),
  /** Stored trimmed; an empty text removes it. */
  botContext: z.string().trim().max(BOT_CONTEXT_MAX).optional(),
  /** Only the texts sent are replaced. */
  botTexts: botTextsSchema.partial().optional(),
});

export class CustomerBotSettingsDto extends createZodDto(customerBotSettingsSchema) {}
export class UpdateCustomerBotSettingsDto extends createZodDto(updateCustomerBotSettingsSchema) {}
