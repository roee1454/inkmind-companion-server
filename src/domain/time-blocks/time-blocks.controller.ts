import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  CreateTimeBlockDto,
  TimeBlockDto,
  TimeBlocksQueryDto,
} from './time-blocks.dto.js';
import { TimeBlocksService } from './time-blocks.service.js';

@ApiTags('time-blocks')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('time-blocks')
export class TimeBlocksController {
  constructor(private readonly blocks: TimeBlocksService) {}

  @Get()
  @ApiOperation({
    summary:
      'Blocked time, soonest first; filter by artist and by overlap with a range',
  })
  @ZodResponse({ status: 200, type: [TimeBlockDto] })
  list(@Query() query: TimeBlocksQueryDto): Promise<TimeBlockDto[]> {
    return this.blocks.list(query);
  }

  @Post()
  @ApiOperation({
    summary: 'Block an artist’s time (reserve duty, vacation, a meeting)',
    description:
      'Slots inside it stop being offered. Appointments already there are not moved: `conflictingAppointments` counts them.',
  })
  @ApiProblems(400, 403, 404)
  @ZodResponse({ status: 201, type: TimeBlockDto })
  create(
    @CurrentUser() actor: AuthUser,
    @Body() dto: CreateTimeBlockDto,
  ): Promise<TimeBlockDto> {
    return this.blocks.create(dto, actor);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiProblems(403, 404)
  async remove(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.blocks.remove(id, actor);
  }
}
