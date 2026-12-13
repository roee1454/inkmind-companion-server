import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  DevResetInputDto,
  DevResetResultDto,
  DevToolsStatusDto,
} from './dev-tools.dto.js';
import { DevToolsService } from './dev-tools.service.js';

@ApiTags('dev-tools')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('dev-tools')
export class DevToolsController {
  constructor(private readonly devTools: DevToolsService) {}

  @Get()
  @ZodResponse({
    status: 200,
    type: DevToolsStatusDto,
    description: 'Whether this deployment allows the reset tools',
  })
  status(): DevToolsStatusDto {
    return { enabled: this.devTools.enabled };
  }

  @AdminOnly()
  @ApiProblems(400)
  @Post('reset')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: DevResetResultDto,
    description: 'Rows removed per table; 403 `dev_tools_disabled` outside dev',
  })
  reset(@Body() dto: DevResetInputDto): Promise<DevResetResultDto> {
    return this.devTools.reset(dto.scope);
  }
}
