import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CustomerMessenger } from './customer-messenger.service.js';
import { WordingReview } from './templates/review.service.js';
import { TemplateWordingsController } from './templates/wordings.controller.js';
import { TemplateWordings } from './templates/wordings.service.js';
import { WhatsAppDiagnosticsController } from './whatsapp-diagnostics.controller.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import { WhatsAppErrorLog } from './whatsapp-error-log.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.service.js';

/**
 * Credentials, the sending gateway, the error log, the messenger and the wordings of the templates: what the bot, the
 * webhook and staff actions share.
 */
@Module({
  imports: [ConversationsModule, NotificationsModule],
  controllers: [WhatsAppDiagnosticsController, TemplateWordingsController],
  providers: [
    WhatsAppConfig,
    WhatsAppGateway,
    WhatsAppErrorLog,
    CustomerMessenger,
    WordingReview,
    TemplateWordings,
  ],
  exports: [
    WhatsAppConfig,
    WhatsAppGateway,
    WhatsAppErrorLog,
    CustomerMessenger,
    WordingReview,
    TemplateWordings,
  ],
})
export class WhatsAppModule {}
