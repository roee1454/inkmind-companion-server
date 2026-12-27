import { Body, Controller, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { ConversationDto } from '../conversations.dto.js';
import { ConversationMarksDto } from './marks.dto.js';
import { ConversationMarksService } from './marks.service.js';

@ApiTags('conversations')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('conversations')
export class ConversationMarksController {
  constructor(private readonly marks: ConversationMarksService) {}

  @Patch(':id/marks')
  @ApiOperation({
    summary: 'Mark a conversation unread, archive it, pin it or mute it (BC-197)',
    description:
      'Unread and archived are shared by the studio; pinned and muted are the caller’s own. An archived conversation comes back by itself when the customer or staff write in it, or the bot calls staff.',
  })
  @ApiProblems(400, 404, 409)
  @ZodResponse({ status: 200, type: ConversationDto })
  set(@Param('id') id: string, @CurrentUser() staff: AuthUser, @Body() dto: ConversationMarksDto): Promise<ConversationDto> {
    return this.marks.set(id, staff.id, dto);
  }
}
