import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import {
  CloseSessionDto,
  ProjectFinanceDto,
} from '../../payments/payments.dto.js';
import { CloseSessionService } from './close-session.service.js';

@ApiTags('payments')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('appointments')
export class CloseSessionController {
  constructor(private readonly closing: CloseSessionService) {}

  @Post(':id/close-session')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'PaymentsController_closeSession',
    summary:
      'Close a tattoo session: final price (or no charge) and the payments taken, in one step',
    description:
      'The only way a session or touch-up becomes completed. Returns the project finance after closing.',
  })
  @ApiProblems(400, 403, 404, 409)
  @ZodResponse({ status: 200, type: ProjectFinanceDto })
  closeSession(
    @Param('id') id: string,
    @Body() dto: CloseSessionDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectFinanceDto> {
    return this.closing.closeSession(id, dto, actor);
  }
}
