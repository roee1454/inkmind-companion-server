import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { AnswerParkedQuestionDto, ParkedQuestionsDto, ParkedQuestionsQueryDto, ResolveParkedQuestionDto } from './parked-questions.dto.js';
import { ParkedQuestionActions } from './parked-questions.service.js';

/** BC-087: questions the bot could not answer and passed to staff while it carried on with the booking. */
@ApiTags('parked-questions')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('parked-questions')
export class ParkedQuestionsController {
  constructor(private readonly questions: ParkedQuestionActions) {}

  @Get()
  @ApiOperation({ summary: 'Parked questions, oldest first: the ones waiting for staff, or all with `state=all`' })
  @ZodResponse({ status: 200, type: ParkedQuestionsDto })
  list(@Query() query: ParkedQuestionsQueryDto) {
    return this.questions.list(query);
  }

  @Post(':id/answer')
  @ApiOperation({
    summary: 'Send staff’s answer to the customer and mark the question answered',
    description:
      'The conversation stays with whoever has it (the bot keeps it) and a bot turn waiting to run is not dropped. 409 `parked_question_not_open` when it was already answered or closed, `whatsapp_window_closed` after the 24-hour window (send a template, then `resolve`), `conversation_blocked` for a blocked customer.',
  })
  @ApiProblems(400, 404, 409, 502)
  @ZodResponse({ status: 201, type: MessageDto })
  answer(@Param('id') id: string, @CurrentUser() staff: AuthUser, @Body() dto: AnswerParkedQuestionDto) {
    return this.questions.answer(id, staff, dto);
  }

  @Post(':id/resolve')
  @HttpCode(204)
  @ApiOperation({ summary: 'Close the question without sending: answered another way, or no answer is needed' })
  @ApiProblems(400, 404, 409)
  async resolve(@Param('id') id: string, @CurrentUser() staff: AuthUser, @Body() dto: ResolveParkedQuestionDto): Promise<void> {
    await this.questions.resolve(id, staff, dto);
  }
}
