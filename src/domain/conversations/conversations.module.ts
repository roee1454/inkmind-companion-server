import { Module } from '@nestjs/common';
import { ConversationAdvanceService } from './conversation-advance.service.js';
import { ConversationFactsLoader } from './conversation-facts.loader.js';
import { ConversationReconciler } from './conversation-reconciler.service.js';
import { ConversationStateService } from './conversation-state.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { MessageMediaController } from './message-media.controller.js';
import { MessagesService } from './messages.service.js';
import { BotTurnScheduler, TurnRegistry } from './turn-registry.service.js';

const SHARED = [
  ConversationsService,
  MessagesService,
  ConversationStateService,
  ConversationFactsLoader,
  ConversationAdvanceService,
  ConversationReconciler,
  TurnRegistry,
  BotTurnScheduler,
];

@Module({
  controllers: [ConversationsController, MessageMediaController],
  providers: SHARED,
  exports: SHARED,
})
export class ConversationsModule {}
