import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { AnalyticsQueryDto, AnalyticsSummaryDto } from './analytics.dto.js';
import { AnalyticsService } from './analytics.service.js';

@ApiTags('analytics')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('studio')
  @ApiOperation({
    summary:
      'Leads, sources, funnel, artists, styles and health for a time range',
    description:
      'Owners and admins see the whole studio; an artist sees only their own appointments.',
  })
  @ZodResponse({ status: 200, type: AnalyticsSummaryDto })
  studio(
    @CurrentUser() actor: AuthUser,
    @Query() query: AnalyticsQueryDto,
  ): Promise<AnalyticsSummaryDto> {
    return this.analytics.studio(actor, query.timeRange);
  }
}
