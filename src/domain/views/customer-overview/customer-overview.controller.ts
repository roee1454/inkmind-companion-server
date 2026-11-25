import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { CustomerOverviewDto } from './customer-overview.dto.js';
import { CustomerOverviewService } from './customer-overview.service.js';

@ApiTags('customers')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('customers')
export class CustomerOverviewController {
  constructor(private readonly overviews: CustomerOverviewService) {}

  @Get(':id/overview')
  @ApiOperation({
    operationId: 'CustomersController_overview',
    summary: "The customer card: the customer's projects and money",
  })
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: CustomerOverviewDto })
  overview(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<CustomerOverviewDto> {
    return this.overviews.overview(id, actor);
  }
}
