import { Module } from '@nestjs/common';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { OnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';

@Module({
  imports: [SettingsModule, StaffModule],
  controllers: [OnboardingController],
  providers: [OnboardingService],
})
export class OnboardingModule {}
