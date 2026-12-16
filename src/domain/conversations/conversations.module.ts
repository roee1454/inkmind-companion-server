import { Module } from '@nestjs/common';
import { BotTurnLogService } from './turn-log/turn-log.service.js';
import { BotQuestionService } from './bot-question/bot-question.service.js';
import { ConversationControlController } from './control/control.controller.js';
import { ConversationControlService } from './control/control.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { MessageMediaController } from './messages/media.controller.js';
import { MessagesService } from './messages/messages.service.js';
import { BotTurnScheduler } from './turns/registry.service.js';

const SHARED = [
  ConversationsService,
  MessagesService,
  ConversationControlService,
  BotQuestionService,
  BotTurnLogService,
  BotTurnScheduler,
];

@Module({
  controllers: [ConversationsController, MessageMediaController, ConversationControlController],
  providers: SHARED,
  exports: SHARED,
})
export class ConversationsModule {}
