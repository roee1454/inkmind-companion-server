import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { CustomerMessaging } from './customer-messaging.service.js';

@Module({
  imports: [ConversationsModule, WhatsAppCoreModule],
  providers: [CustomerMessaging],
  exports: [CustomerMessaging],
})
export class CustomerMessagingModule {}
