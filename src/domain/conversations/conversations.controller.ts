import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  ConversationDto,
  MessagesPageDto,
  MessagesQueryDto,
  SeenResultDto,
  UnseenCountDto,
} from './conversations.dto.js';
import { ConversationsService } from './conversations.service.js';

@ApiTags('conversations')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @ZodResponse({
    status: 200,
    type: [ConversationDto],
    description: 'The inbox: newest message first',
  })
  list(): Promise<ConversationDto[]> {
    return this.conversations.list();
  }

  @Get('unseen-count')
  @ZodResponse({
    status: 200,
    type: UnseenCountDto,
    description:
      'Customer messages nobody has seen yet, across all conversations',
  })
  async unseenCount(): Promise<UnseenCountDto> {
    return { count: await this.conversations.unseenCount() };
  }

  @Get(':id/messages')
  @ApiProblems(400, 404)
  @ZodResponse({
    status: 200,
    type: MessagesPageDto,
    description: 'The newest messages, oldest first. Page back with `before`.',
  })
  messages(
    @Param('id') id: string,
    @Query() query: MessagesQueryDto,
  ): Promise<MessagesPageDto> {
    return this.conversations.messages(id, query);
  }

  @Post(':id/seen')
  @HttpCode(200)
  @ApiProblems(404)
  @ZodResponse({
    status: 200,
    type: SeenResultDto,
    description:
      'Marks the customer’s messages seen and reads the conversation’s notifications',
  })
  seen(@Param('id') id: string): Promise<SeenResultDto> {
    return this.conversations.markSeen(id);
  }
}
