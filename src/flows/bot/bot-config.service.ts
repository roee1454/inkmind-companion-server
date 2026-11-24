import { Injectable } from '@nestjs/common';
import {
  toStudioAgentConfig,
  type StudioAgentRuntimeConfig,
} from './bot-config.rules.js';
import { SettingsService } from '../../domain/settings/settings.service.js';

/** The studio's settings as the bot reads them on every turn. */
@Injectable()
export class StudioAgentConfigService {
  constructor(private readonly settings: SettingsService) {}

  async get(): Promise<StudioAgentRuntimeConfig> {
    return toStudioAgentConfig(await this.settings.get());
  }
}
