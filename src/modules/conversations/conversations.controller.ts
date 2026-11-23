import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { ActiveProjectResultDto } from '../projects/projects.dto.js';
import { ProjectReadService } from '../projects/project-read.service.js';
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
  constructor(
    private readonly conversations: ConversationsService,
    private readonly projects: ProjectReadService,
  ) {}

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

  @Get(':id/project')
  @ApiOperation({
    summary: "The customer's active piece, for the conversation header",
    description:
      'The open project with the soonest upcoming appointment, else the one whose stage moved last; null when there is none.',
  })
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: ActiveProjectResultDto })
  async project(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<ActiveProjectResultDto> {
    return { active: await this.projects.activeForConversation(id, actor) };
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
