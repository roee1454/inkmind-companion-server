import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { CustomerMessenger } from './customer-messenger.service.js';
import { WhatsAppDiagnosticsController } from './whatsapp-diagnostics.controller.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import { WhatsAppErrorLog } from './whatsapp-error-log.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.service.js';

/** Credentials, the sending gateway, the error log and the messenger: what the bot, the webhook and staff actions share. */
@Module({
  imports: [ConversationsModule],
  controllers: [WhatsAppDiagnosticsController],
  providers: [
    WhatsAppConfig,
    WhatsAppGateway,
    WhatsAppErrorLog,
    CustomerMessenger,
  ],
  exports: [
    WhatsAppConfig,
    WhatsAppGateway,
    WhatsAppErrorLog,
    CustomerMessenger,
  ],
})
export class WhatsAppModule {}
