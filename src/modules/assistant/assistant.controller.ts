import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantConversationsService } from './assistant-conversations.service.js';
import {
  EditMcpActionDto,
  McpActionDto,
  McpConversationDetailDto,
  McpConversationDto,
  PendingActionsCountDto,
  SendMcpMessageDto,
  SendMcpMessageResultDto,
} from './assistant.dto.js';

/** The staff assistant: a chat per person, and the approval cards its write tools produce. */
@ApiTags('assistant')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('assistant')
export class AssistantController {
  constructor(
    private readonly conversations: AssistantConversationsService,
    private readonly actions: AssistantActionsService,
  ) {}

  @Get('conversations')
  @ApiOperation({
    summary: "The signed-in person's assistant chats, latest first",
  })
  @ZodResponse({ status: 200, type: [McpConversationDto] })
  list(@CurrentUser() actor: AuthUser) {
    return this.conversations.list(actor);
  }

  @Post('conversations')
  @ApiOperation({
    summary: 'Start a chat',
    description:
      'Only the latest 30 chats are kept; older ones are deleted with their messages.',
  })
  @ZodResponse({ status: 201, type: McpConversationDto })
  create(@CurrentUser() actor: AuthUser) {
    return this.conversations.create(actor);
  }

  @Get('conversations/pending-actions-count')
  @ApiOperation({
    summary: 'Actions waiting for approval across all of the person’s chats',
  })
  @ZodResponse({ status: 200, type: PendingActionsCountDto })
  async pendingCount(@CurrentUser() actor: AuthUser) {
    return { count: await this.conversations.pendingActionsCount(actor) };
  }

  @Get('conversations/:id')
  @ApiOperation({
    summary: 'A chat with its messages and actions, oldest first',
  })
  @ZodResponse({ status: 200, type: McpConversationDetailDto })
  get(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.conversations.get(id, actor);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a chat with its messages and actions' })
  async remove(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    await this.conversations.remove(id, actor);
  }

  @Post('conversations/:id/messages')
  @ApiOperation({
    summary: 'Say something to the assistant',
    description:
      'Returns its answer and the actions it proposed. Nothing is changed until an action is approved.',
  })
  @ApiProblems(502)
  @ZodResponse({ status: 201, type: SendMcpMessageResultDto })
  send(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: SendMcpMessageDto,
  ) {
    return this.conversations.send(id, actor, dto.text);
  }

  @Post('conversations/:id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark the chat as read' })
  @ZodResponse({ status: 200, type: McpConversationDto })
  markRead(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.conversations.markRead(id, actor);
  }

  @Post('actions/:id/approve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Approve and run a proposed action, as the person approving',
    description:
      'The undo window is five minutes. When the change itself fails (the slot is taken) the action stays pending and the problem says why.',
  })
  @ApiProblems(409, 422)
  @ZodResponse({ status: 200, type: McpActionDto })
  approve(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.actions.execute(id, actor);
  }

  @Post('actions/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Dismiss a proposed action' })
  @ZodResponse({ status: 200, type: McpActionDto })
  cancel(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.actions.cancel(id, actor);
  }

  @Post('actions/:id/undo')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Take back an action within its undo window',
    description:
      'Marks it cancelled; there is no inverse mutation (a sent message cannot be unsent).',
  })
  @ApiProblems(409)
  @ZodResponse({ status: 200, type: McpActionDto })
  undo(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.actions.undo(id, actor);
  }

  @Patch('actions/:id')
  @ApiOperation({
    summary:
      'Open or close editing of a proposed action, optionally replacing its arguments',
  })
  @ApiProblems(409)
  @ZodResponse({ status: 200, type: McpActionDto })
  edit(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: EditMcpActionDto,
  ) {
    return this.actions.setEditing(id, actor, dto.editing, dto.args);
  }
}
