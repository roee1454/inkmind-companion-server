import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { WhatsAppModule } from '../../domain/whatsapp/whatsapp.module.js';
import { HealthDeclarationWebhookController } from './health-declaration-webhook.controller.js';
import { HealthDeclarationWebhookService } from './health-declaration-webhook.service.js';

@Module({
  imports: [
    AppointmentsModule,
    ConversationsModule,
    CustomersModule,
    SettingsModule,
    WhatsAppModule,
  ],
  controllers: [HealthDeclarationWebhookController],
  providers: [HealthDeclarationWebhookService],
})
export class HealthDeclarationModule {}
