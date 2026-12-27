import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { CostSettingsDto, CostsMonthDto, CostsQueryDto } from './costs.dto.js';
import { CostsService } from './costs.service.js';

/** What the system costs each month: the bot's models (Google), WhatsApp and Groq (BC-074). Owners and admins only. */
@ApiTags('costs')
@ApiBearerAuth()
@ApiProblems(401, 403)
@AdminOnly()
@Controller('costs')
export class CostsController {
  constructor(private readonly costs: CostsService) {}

  @Get('monthly')
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: CostsMonthDto })
  monthly(@Query() query: CostsQueryDto): Promise<CostsMonthDto> {
    return this.costs.month(query.month);
  }

  /** Fetches the month from Meta now, whatever the age of the stored figures. */
  @Post('refresh')
  @HttpCode(200)
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: CostsMonthDto })
  refresh(@Query() query: CostsQueryDto): Promise<CostsMonthDto> {
    return this.costs.refresh(query.month);
  }

  @Put('settings')
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: CostSettingsDto })
  updateSettings(@Body() dto: CostSettingsDto): Promise<CostSettingsDto> {
    return this.costs.updateSettings(dto);
  }
}
