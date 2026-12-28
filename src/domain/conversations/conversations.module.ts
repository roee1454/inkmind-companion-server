import { Module } from '@nestjs/common';
import { BotTurnLogService } from './turn-log/turn-log.service.js';
import { BotQuestionService } from './bot-question/bot-question.service.js';
import { ConversationControlController } from './control/control.controller.js';
import { ConversationControlService } from './control/control.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { ConversationMarksController } from './marks/marks.controller.js';
import { ConversationMarksService } from './marks/marks.service.js';
import { MessageMediaController } from './messages/media.controller.js';
import { MessagesService } from './messages/messages.service.js';
import { VoiceNotesService } from './messages/voice-notes.service.js';
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { BotTurnScheduler } from './turns/registry.service.js';
import { ParkedQuestionsService } from './parked-questions/parked-questions.service.js';
import { PastChatsController } from './past-chats/past-chats.controller.js';
import { PastChatsService } from './past-chats/past-chats.service.js';

const SHARED = [
  ConversationsService,
  MessagesService,
  VoiceNotesService,
  ConversationControlService,
  BotQuestionService,
  BotTurnLogService,
  BotTurnScheduler,
  ParkedQuestionsService,
  ConversationMarksService,
  PastChatsService,
];

@Module({
  controllers: [ConversationsController, MessageMediaController, ConversationControlController, ConversationMarksController, PastChatsController],
  providers: [...SHARED, SpeechToText],
  exports: SHARED,
})
export class ConversationsModule {}
