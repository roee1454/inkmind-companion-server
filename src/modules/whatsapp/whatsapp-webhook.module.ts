import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationTurnsModule } from '../conversation-turns/conversation-turns.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { InboundMessageService } from './webhook/inbound-message.service.js';
import { InboundRoutingService } from './webhook/inbound-routing.service.js';
import { WhatsAppWebhookController } from './webhook/whatsapp-webhook.controller.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { BotModule } from '../bot/bot.module.js';

/** The WhatsApp surface: Meta's webhook. */
@Module({
  imports: [
    WhatsAppModule,
    ConversationTurnsModule,
    ConversationsModule,
    SettingsModule,
    AppointmentsModule,
    BotModule,
  ],
  controllers: [WhatsAppWebhookController],
  providers: [InboundMessageService, InboundRoutingService],
})
export class WhatsAppWebhookModule {}
