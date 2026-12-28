import { Module } from '@nestjs/common';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { FaqModule } from '../../domain/faq/faq.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { OnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';

@Module({
  imports: [
    SettingsModule,
    StaffModule,
    WhatsAppModule,
    FaqModule,
    ClosuresModule,
    ConversationsModule,
  ],
  controllers: [OnboardingController],
  providers: [OnboardingService],
})
export class OnboardingModule {}
