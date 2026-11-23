import { Injectable } from '@nestjs/common';
import type { Settings } from '../../../generated/prisma/client.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { SettingsService } from '../settings.service.js';
import type { AiSettingsDto, UpdateAiSettingsDto } from './ai-settings.dto.js';

/**
 * The bot's on/off switch and generation settings. The model itself is fixed by the AI integration
 * and is not a setting. Turning the bot on or off tells the team, since customers notice the difference.
 */
@Injectable()
export class AiSettingsService {
  constructor(
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async get(): Promise<AiSettingsDto> {
    return toDto(await this.settings.get());
  }

  async update(dto: UpdateAiSettingsDto): Promise<AiSettingsDto> {
    const before = await this.settings.get();
    const row = await this.settings.update({
      aiEnabled: dto.aiEnabled,
      aiTemperature: dto.temperature,
      aiMaxTokens: dto.maxTokens,
      aiSystemInstructions: dto.systemInstructions,
    });
    if (dto.aiEnabled !== undefined && dto.aiEnabled !== before.aiEnabled) {
      await this.notifications.create(
        dto.aiEnabled
          ? {
              title: 'סוכן ה-AI הופעל',
              message: 'הבוט חזר לפעילות ומשיב ללקוחות בוואטסאפ.',
              type: 'info',
              link: '/settings/ai',
            }
          : {
              title: 'סוכן ה-AI הושבת',
              message:
                'הבוט הושבת. כל השיחות מנוהלות כעת במענה ידני על ידי הצוות.',
              type: 'warning',
              link: '/settings/ai',
            },
      );
    }
    return toDto(row);
  }
}

const toDto = (row: Settings): AiSettingsDto => ({
  aiEnabled: row.aiEnabled,
  temperature: row.aiTemperature,
  maxTokens: row.aiMaxTokens,
  systemInstructions: row.aiSystemInstructions,
});
