import { Module } from '@nestjs/common';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import { WhatsAppErrorLog } from './whatsapp-error-log.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.js';

/** Credentials, the sending gateway and the error log: what the bot, the webhook and staff actions share. */
@Module({
  providers: [WhatsAppConfig, WhatsAppGateway, WhatsAppErrorLog],
  exports: [WhatsAppConfig, WhatsAppGateway, WhatsAppErrorLog],
})
export class WhatsAppCoreModule {}
