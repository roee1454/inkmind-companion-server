import { Module } from '@nestjs/common';
import { WhatsAppDiagnosticsController } from './whatsapp-diagnostics.controller.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import { WhatsAppErrorLog } from './whatsapp-error-log.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.js';

/** Credentials, the sending gateway, the error log and the admin diagnostics: what the bot, the webhook and staff actions share. */
@Module({
  controllers: [WhatsAppDiagnosticsController],
  providers: [WhatsAppConfig, WhatsAppGateway, WhatsAppErrorLog],
  exports: [WhatsAppConfig, WhatsAppGateway, WhatsAppErrorLog],
})
export class WhatsAppCoreModule {}
