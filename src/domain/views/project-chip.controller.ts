import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { ProjectReadService } from '../../modules/projects/project-read.service.js';
import { ActiveProjectResultDto } from '../../modules/projects/projects.dto.js';

@ApiTags('conversations')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('conversations')
export class ProjectChipController {
  constructor(private readonly projects: ProjectReadService) {}

  @Get(':id/project')
  @ApiOperation({
    operationId: 'ConversationsController_project',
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
}
