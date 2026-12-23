import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CostsModule } from '../../domain/costs/costs.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { InboundMediaService } from './inbound-media.service.js';
import { InboundMessageService } from './inbound-message.service.js';
import { MediaRetryQueue } from './media/media-retry.queue.js';
import { MediaRetryWorker } from './media/media-retry.worker.js';
import { AccountChangeService } from './meta-events/account.service.js';
import { DeliveryStatusService } from './meta-events/delivery.service.js';
import { IdentityChangeService } from './meta-events/identity.service.js';
import { PhoneAppEchoService } from './meta-events/phone-app.service.js';
import { SimulationController } from './simulation/simulation.controller.js';
import { SimulationService } from './simulation/simulation.service.js';
import { SimulationRunTools } from './simulation/run.tools.js';
import { SimulationTools } from './simulation/simulation.tools.js';
import { SimulationTokenGuard } from '../../platform/common/auth/simulation-token.guard.js';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller.js';

/** Meta's webhook: signature, parsing, media, routing a message to its conversation; and the simulated customers that use the same path (over HTTP and as MCP tools). */
@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    CostsModule,
    CustomersModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [WhatsAppWebhookController, SimulationController],
  providers: [
    InboundMessageService,
    InboundMediaService,
    MediaRetryQueue,
    MediaRetryWorker,
    DeliveryStatusService,
    PhoneAppEchoService,
    IdentityChangeService,
    AccountChangeService,
    SimulationService,
    SimulationTokenGuard,
    SimulationTools,
    SimulationRunTools,
  ],
})
export class WhatsAppWebhookModule {}
