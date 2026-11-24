import { Module } from '@nestjs/common';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationActionsModule } from '../conversation-actions/conversation-actions.module.js';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { HealthDeclarationWebhookController } from './health-declaration-webhook.controller.js';
import { HealthDeclarationWebhookService } from './health-declaration-webhook.service.js';

@Module({
  imports: [
    AppointmentsModule,
    BotModule,
    ConversationActionsModule,
    ConversationsModule,
    GoogleCalendarModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [HealthDeclarationWebhookController],
  providers: [HealthDeclarationWebhookService],
})
export class HealthDeclarationModule {}
