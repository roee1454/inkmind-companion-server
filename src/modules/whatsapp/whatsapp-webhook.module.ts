import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BotModule } from '../bot/bot.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { InboundMessageService } from './webhook/inbound-message.service.js';
import { InboundRoutingService } from './webhook/inbound-routing.service.js';
import { WhatsAppWebhookController } from './webhook/whatsapp-webhook.controller.js';
import { WhatsAppDiagnosticsController } from './whatsapp-diagnostics.controller.js';
import { WhatsAppCoreModule } from './whatsapp-core.module.js';

/** The WhatsApp surface: Meta's webhook and the admin diagnostics. */
@Module({
  imports: [
    WhatsAppCoreModule,
    BotModule,
    ConversationStateModule,
    ConversationsModule,
    SettingsModule,
    AppointmentsModule,
  ],
  controllers: [WhatsAppWebhookController, WhatsAppDiagnosticsController],
  providers: [InboundMessageService, InboundRoutingService],
})
export class WhatsAppWebhookModule {}
