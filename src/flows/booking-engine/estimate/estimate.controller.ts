import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { SendEstimateDto } from './estimate.dto.js';
import { ProjectEstimate } from './estimate.service.js';

/** The project itself is served by `domain/projects`; an estimate starts a booking with the bot, so it is the engine's. */
@ApiTags('projects')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('projects')
export class ProjectEstimateController {
  constructor(private readonly estimates: ProjectEstimate) {}

  @Post(':id/estimate')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'ProjectsController_sendEstimate',
    summary: 'Send the customer the estimate of the tattoo, and let the bot find a time',
    description:
      'For a project with no session yet, usually after its consultation. What was already paid counts in the deposit. Sent again before the customer picks a time, it replaces the estimate. 409 `whatsapp_window_closed` when 24 hours passed and the template is not approved; nothing is saved then.',
  })
  @ApiProblems(400, 403, 404, 409)
  async send(@Param('id') id: string, @Body() dto: SendEstimateDto, @CurrentUser() staff: AuthUser): Promise<void> {
    await this.estimates.send(id, dto, staff);
  }
}
