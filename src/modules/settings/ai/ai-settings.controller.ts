import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { AiSettingsDto, UpdateAiSettingsDto } from './ai-settings.dto.js';
import { AiSettingsService } from './ai-settings.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/ai')
export class AiSettingsController {
  constructor(private readonly ai: AiSettingsService) {}

  @Get()
  @ZodResponse({ status: 200, type: AiSettingsDto })
  get(): Promise<AiSettingsDto> {
    return this.ai.get();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ZodResponse({
    status: 200,
    type: AiSettingsDto,
    description: 'Only the fields sent are changed',
  })
  update(@Body() dto: UpdateAiSettingsDto): Promise<AiSettingsDto> {
    return this.ai.update(dto);
  }
}
