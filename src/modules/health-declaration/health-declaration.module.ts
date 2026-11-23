import { Module } from '@nestjs/common';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationActionsModule } from '../conversation-actions/conversation-actions.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { HealthDeclarationWebhookController } from './health-declaration-webhook.controller.js';
import { HealthDeclarationWebhookService } from './health-declaration-webhook.service.js';

@Module({
  imports: [
    AppointmentsModule,
    BotModule,
    ConversationActionsModule,
    ConversationsModule,
    GoogleCalendarModule,
    SchedulingCoreModule,
    SettingsModule,
    WhatsAppCoreModule,
  ],
  controllers: [HealthDeclarationWebhookController],
  providers: [HealthDeclarationWebhookService],
})
export class HealthDeclarationModule {}
