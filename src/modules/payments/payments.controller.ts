import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { CloseSessionDto, ProjectFinanceDto } from './payments.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('payments')
@ApiBearerAuth()
@ApiProblems(401)
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('projects/:id/finance')
  @ApiOperation({
    summary: "A project's appointments, payments and balance",
  })
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: ProjectFinanceDto })
  finance(@Param('id') id: string): Promise<ProjectFinanceDto> {
    return this.payments.finance(id);
  }

  @Post('appointments/:id/close-session')
  @HttpCode(200)
  @ApiOperation({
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
    return this.payments.closeSession(id, dto, actor);
  }
}
