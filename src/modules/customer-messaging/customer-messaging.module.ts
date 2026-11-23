import { Module } from '@nestjs/common';
import { ConversationStateModule } from '../conversation-state/conversation-state.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { WhatsAppCoreModule } from '../whatsapp/whatsapp-core.module.js';
import { CustomerMessaging } from './customer-messaging.service.js';

@Module({
  imports: [ConversationStateModule, ConversationsModule, WhatsAppCoreModule],
  providers: [CustomerMessaging],
  exports: [CustomerMessaging],
})
export class CustomerMessagingModule {}
