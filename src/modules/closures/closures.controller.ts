import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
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
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  ClosureDto,
  CreateClosureDto,
  CreateClosuresBatchDto,
  HolidayDto,
  HolidaysQueryDto,
  UpdateClosureDto,
  UpdateClosureGroupDto,
} from './closures.dto.js';
import { ClosuresService } from './closures.service.js';

@ApiTags('closures')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('closures')
export class ClosuresController {
  constructor(private readonly closures: ClosuresService) {}

  @Get()
  @ZodResponse({
    status: 200,
    type: [ClosureDto],
    description: 'Every closure, by date',
  })
  list(): Promise<ClosureDto[]> {
    return this.closures.list();
  }

  @Get('holidays')
  @ApiProblems(502)
  @ApiOperation({
    summary:
      'Jewish holidays for the next ten years (Hebcal.com, CC BY: credit it where shown)',
  })
  @ZodResponse({ status: 200, type: [HolidayDto] })
  holidays(@Query() query: HolidaysQueryDto): Promise<HolidayDto[]> {
    return this.closures.holidays(query.includeMinor);
  }

  @AdminOnly()
  @ApiProblems(400)
  @Post()
  @ZodResponse({ status: 201, type: ClosureDto })
  create(@Body() dto: CreateClosureDto): Promise<ClosureDto> {
    return this.closures.create(dto);
  }

  @AdminOnly()
  @ApiProblems(400)
  @Post('batch')
  @ApiOperation({
    summary:
      'Create many closures in one transaction; ones that already exist are skipped',
  })
  @ZodResponse({
    status: 201,
    type: [ClosureDto],
    description: 'Only the closures that were created',
  })
  createMany(@Body() dto: CreateClosuresBatchDto): Promise<ClosureDto[]> {
    return this.closures.createMany(dto.items);
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ApiOperation({ summary: 'Set one reason on several closures' })
  @ZodResponse({
    status: 200,
    type: [ClosureDto],
    description: 'The closures that were updated',
  })
  updateGroup(@Body() dto: UpdateClosureGroupDto): Promise<ClosureDto[]> {
    return this.closures.updateGroupReason(dto.ids, dto.reason);
  }

  @AdminOnly()
  @ApiProblems(400, 404)
  @Patch(':id')
  @ZodResponse({ status: 200, type: ClosureDto })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateClosureDto,
  ): Promise<ClosureDto> {
    return this.closures.update(id, dto);
  }

  @AdminOnly()
  @ApiProblems(404)
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string): Promise<void> {
    await this.closures.remove(id);
  }
}
