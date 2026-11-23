import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { ProjectFinanceDto } from './payments.dto.js';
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
}
