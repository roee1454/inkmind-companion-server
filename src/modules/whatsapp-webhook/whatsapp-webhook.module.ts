import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationTurnsModule } from '../conversation-turns/conversation-turns.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { InboundCustomerService } from './inbound-customer.service.js';
import { InboundMediaService } from './inbound-media.service.js';
import { InboundTurnScheduling } from './inbound-turn-scheduling.service.js';
import { InboundMessageService } from './inbound-message.service.js';
import { InboundRoutingService } from './inbound-routing.service.js';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { BotModule } from '../bot/bot.module.js';

/** Meta's webhook: inbound messages and statuses become stored messages and scheduled bot turns. */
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
  controllers: [WhatsAppWebhookController],
  providers: [
    InboundMessageService,
    InboundCustomerService,
    InboundMediaService,
    InboundRoutingService,
    InboundTurnScheduling,
  ],
})
export class WhatsAppWebhookModule {}
