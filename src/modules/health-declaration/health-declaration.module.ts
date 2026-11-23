import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { CustomerMessagingModule } from '../customer-messaging/customer-messaging.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { HealthDeclarationCompletion } from './health-declaration-completion.service.js';
import { HealthDeclarationWebhookController } from './health-declaration-webhook.controller.js';
import { HealthDeclarationWebhookService } from './health-declaration-webhook.service.js';

@Module({
  imports: [
    AppointmentsModule,
    BotModule,
    CustomerMessagingModule,
    ConversationStateModule,
    SchedulingModule,
    SettingsModule,
    WhatsAppCoreModule,
  ],
  controllers: [HealthDeclarationWebhookController],
  providers: [HealthDeclarationCompletion, HealthDeclarationWebhookService],
  exports: [HealthDeclarationCompletion],
})
export class HealthDeclarationModule {}
