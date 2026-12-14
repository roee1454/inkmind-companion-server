import { Module } from '@nestjs/common';
import { AiSettingsController } from './ai/ai-settings.controller.js';
import { AiSettingsService } from './ai/ai-settings.service.js';
import { CustomerBotSettingsController } from './customer-bot/customer-bot.controller.js';
import { CustomerBotSettingsService } from './customer-bot/customer-bot.service.js';
import { PolicyController } from './policy/policy.controller.js';
import { PolicyService } from './policy/policy.service.js';
import { ProjectPolicyController } from './project-policy/project-policy.controller.js';
import { ProjectPolicyService } from './project-policy/project-policy.service.js';
import { SettingsService } from './settings.service.js';
import { StudioSettingsController } from './studio/studio.controller.js';
import { StudioSettingsService } from './studio/studio-settings.service.js';

@Module({
  controllers: [
    StudioSettingsController,
    AiSettingsController,
    PolicyController,
    ProjectPolicyController,
    CustomerBotSettingsController,
  ],
  providers: [
    SettingsService,
    StudioSettingsService,
    AiSettingsService,
    PolicyService,
    ProjectPolicyService,
    CustomerBotSettingsService,
  ],
  exports: [
    SettingsService,
    StudioSettingsService,
    ProjectPolicyService,
    PolicyService,
  ],
})
export class SettingsModule {}
