import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationTurnsModule } from '../conversation-turns/conversation-turns.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { InboundMessageService } from './webhook/inbound-message.service.js';
import { InboundRoutingService } from './webhook/inbound-routing.service.js';
import { WhatsAppWebhookController } from './webhook/whatsapp-webhook.controller.js';
import { WhatsAppDiagnosticsController } from './whatsapp-diagnostics.controller.js';
import { WhatsAppCoreModule } from './whatsapp-core.module.js';
import { BotModule } from '../bot/bot.module.js';

/** The WhatsApp surface: Meta's webhook and the admin diagnostics. */
@Module({
  imports: [
    WhatsAppCoreModule,
    ConversationTurnsModule,
    ConversationStateModule,
    ConversationsModule,
    SettingsModule,
    AppointmentsModule,
    BotModule,
  ],
  controllers: [WhatsAppWebhookController, WhatsAppDiagnosticsController],
  providers: [InboundMessageService, InboundRoutingService],
})
export class WhatsAppWebhookModule {}
