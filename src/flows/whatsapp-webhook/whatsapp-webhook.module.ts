import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { InboundMediaService } from './inbound-media.service.js';
import { InboundMessageService } from './inbound-message.service.js';
import { InboundRoutingService } from './inbound-routing.service.js';
import { SimulationController } from './simulation/simulation.controller.js';
import { SimulationService } from './simulation/simulation.service.js';
import { SimulationTokenGuard } from './simulation/simulation-token.guard.js';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller.js';

/** Meta's webhook: signature, parsing, media, routing a message to its conversation; and the simulated customers that use the same path. */
@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    CustomersModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [WhatsAppWebhookController, SimulationController],
  providers: [
    InboundMessageService,
    InboundMediaService,
    InboundRoutingService,
    SimulationService,
    SimulationTokenGuard,
  ],
})
export class WhatsAppWebhookModule {}
