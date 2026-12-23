import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { AnalyticsDto, AnalyticsQueryDto, SourceLinksDto } from './analytics.dto.js';
import { AnalyticsService } from './analytics.service.js';

/** Where inquiries come from and how far they get (BC-103). Owners and admins only. */
@ApiTags('analytics')
@ApiBearerAuth()
@ApiProblems(401, 403)
@AdminOnly()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  @ApiOperation({ summary: 'Inquiries of a period by source, how far they got, where they stopped, and by artist and style' })
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: AnalyticsDto })
  inquiries(@Query() query: AnalyticsQueryDto): Promise<AnalyticsDto> {
    return this.analytics.inquiries(query);
  }

  @Get('source-links')
  @ApiOperation({ summary: 'A WhatsApp link per place the studio advertises, so each place gets its own count' })
  @ZodResponse({ status: 200, type: SourceLinksDto })
  sourceLinks(): Promise<SourceLinksDto> {
    return this.analytics.sourceLinks();
  }
}
