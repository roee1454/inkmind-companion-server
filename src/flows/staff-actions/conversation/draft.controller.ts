import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { PendingBotDraftDto, SendBotDraftDto } from './draft.dto.js';
import { BotDraftService } from './draft.service.js';

/** The bot's reply waiting for staff when the bot runs supervised (new engine only). */
@ApiTags('conversation-actions')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('conversations')
export class BotDraftController {
  constructor(private readonly drafts: BotDraftService) {}

  @Get(':id/bot-draft')
  @ApiOperation({ summary: "The bot's reply waiting for staff approval, or null" })
  @ZodResponse({ status: 200, type: PendingBotDraftDto })
  pending(@Param('id') id: string) {
    return this.drafts.pending(id);
  }

  @Post(':id/bot-draft/:turnId/send')
  @ApiOperation({
    summary: "Send the bot's draft, as written or edited",
    description: 'The bot keeps the conversation. 409 `bot_draft_not_pending` when the draft was already sent, dropped or replaced by a newer one.',
  })
  @ApiProblems(409, 502)
  @ZodResponse({ status: 201, type: MessageDto })
  send(@Param('id') id: string, @Param('turnId') turnId: string, @CurrentUser() staff: AuthUser, @Body() dto: SendBotDraftDto) {
    return this.drafts.send(id, turnId, staff, dto);
  }

  @Post(':id/bot-draft/:turnId/discard')
  @HttpCode(204)
  @ApiOperation({ summary: "Drop the bot's draft without sending it" })
  @ApiProblems(409)
  async discard(@Param('id') id: string, @Param('turnId') turnId: string): Promise<void> {
    await this.drafts.discard(id, turnId);
  }
}
