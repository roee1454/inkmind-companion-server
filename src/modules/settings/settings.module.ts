import { Module } from '@nestjs/common';
import { AiSettingsController } from './ai/ai-settings.controller.js';
import { AiSettingsService } from './ai/ai-settings.service.js';
import { FaqController } from './faq/faq.controller.js';
import { FaqService } from './faq/faq.service.js';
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
    FaqController,
  ],
  providers: [
    SettingsService,
    StudioSettingsService,
    AiSettingsService,
    PolicyService,
    ProjectPolicyService,
    FaqService,
  ],
  exports: [SettingsService, ProjectPolicyService, PolicyService, FaqService],
})
export class SettingsModule {}
