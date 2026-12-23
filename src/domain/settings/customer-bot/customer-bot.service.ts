import { Injectable } from '@nestjs/common';
import type { Settings } from '../../../generated/prisma/client.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { botActiveHoursSchema } from '../bot/bot-hours.rules.js';
import { botTextsSchema } from '../settings.rules.js';
import { SettingsService } from '../settings.service.js';
import type { CustomerBotSettings, UpdateCustomerBotSettingsDto } from './customer-bot.dto.js';

/** The settings of the new bot engine, behind the app's "בוט לקוחות" screen. */
@Injectable()
export class CustomerBotSettingsService {
  constructor(private readonly settings: SettingsService) {}

  async get(): Promise<CustomerBotSettings> {
    return toDto(await this.settings.get());
  }

  async update(dto: UpdateCustomerBotSettingsDto): Promise<CustomerBotSettings> {
    const current = await this.settings.get();
    const nudge = dto.requestNudgeHours ?? current.requestNudgeHours;
    const abandon = dto.requestAbandonHours ?? current.requestAbandonHours;
    // Checked on the merged result, so the order of two requests cannot leave the nudge after the abandon.
    if (nudge >= abandon) throw domainError('bot_settings_invalid', 'התזכורת ללקוח צריכה לצאת לפני שהבקשה ננטשת.');
    const hold = dto.holdHours ?? current.holdHours;
    if ((dto.holdReminderHours ?? current.holdReminderHours).some((h) => h >= hold))
      throw domainError('bot_settings_invalid', 'תזכורות השריון צריכות לצאת לפני שהשריון פג.');
    const remind = dto.parkedQuestionReminderHours ?? current.parkedQuestionReminderHours;
    if (remind >= (dto.parkedQuestionEscalateHours ?? current.parkedQuestionEscalateHours))
      throw domainError('bot_settings_invalid', 'התזכורת על שאלה שמחכה צריכה לצאת לפני ההסלמה.');
    const { botTexts, holdReminderHours, ...rest } = dto;
    const row = await this.settings.update({
      ...rest,
      ...(holdReminderHours ? { holdReminderHours: [...holdReminderHours].sort((a, b) => a - b) } : {}),
      ...(botTexts ? { botTexts: { ...botTextsSchema.parse(current.botTexts), ...botTexts } } : {}),
    });
    return toDto(row);
  }
}

const toDto = (row: Settings): CustomerBotSettings => ({
  botLevel: row.botLevel,
  botScheduleMode: row.botScheduleMode,
  botActiveHours: botActiveHoursSchema.parse(row.botActiveHours),
  staffApprovalBeforeHold: row.staffApprovalBeforeHold,
  bookingHorizonDays: row.bookingHorizonDays,
  holdHours: row.holdHours,
  holdReminderHours: row.holdReminderHours,
  requestNudgeHours: row.requestNudgeHours,
  requestAbandonHours: row.requestAbandonHours,
  waitlistOfferMinutes: row.waitlistOfferMinutes,
  waitlistExpiryDays: row.waitlistExpiryDays,
  staffIdleReminderHours: row.staffIdleReminderHours,
  proofReviewReminderHours: row.proofReviewReminderHours,
  parkUnknownQuestions: row.parkUnknownQuestions,
  parkedQuestionReminderHours: row.parkedQuestionReminderHours,
  parkedQuestionEscalateHours: row.parkedQuestionEscalateHours,
  depositConsultation: row.depositConsultation,
  depositSession: row.depositSession,
  depositTouchUp: row.depositTouchUp,
  botContext: row.botContext,
  botTexts: botTextsSchema.parse(row.botTexts),
});
