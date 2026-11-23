import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { MessageMediaController } from './message-media.controller.js';
import { MessagesService } from './messages.service.js';

@Module({
  imports: [ProjectsModule],
  controllers: [ConversationsController, MessageMediaController],
  providers: [ConversationsService, MessagesService],
  exports: [ConversationsService, MessagesService],
})
export class ConversationsModule {}
