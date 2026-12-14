import { Module } from '@nestjs/common';
import { BotTurnLogService } from './turn-log/turn-log.service.js';
import { BotQuestionService } from './bot-question/bot-question.service.js';
import { ConversationAdvanceService } from './state/advance.service.js';
import { ConversationControlController } from './control/control.controller.js';
import { ConversationControlService } from './control/control.service.js';
import { ConversationFactsLoader } from './conversation-facts.loader.js';
import { ConversationReconciler } from './state/reconciler.service.js';
import { ConversationStateService } from './state/state.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { MessageMediaController } from './messages/media.controller.js';
import { MessagesService } from './messages/messages.service.js';
import { BotTurnScheduler, TurnRegistry } from './turns/registry.service.js';

const SHARED = [
  ConversationsService,
  MessagesService,
  ConversationStateService,
  ConversationControlService,
  BotQuestionService,
  BotTurnLogService,
  ConversationFactsLoader,
  ConversationAdvanceService,
  ConversationReconciler,
  TurnRegistry,
  BotTurnScheduler,
];

@Module({
  controllers: [ConversationsController, MessageMediaController, ConversationControlController],
  providers: SHARED,
  exports: SHARED,
})
export class ConversationsModule {}
