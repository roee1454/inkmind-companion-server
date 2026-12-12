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
  HolidayKeyParamDto,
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
      'The Jewish holidays once each, whatever the year, with whether the studio is closed for them every year (Hebcal.com, CC BY: credit it where shown)',
  })
  @ZodResponse({ status: 200, type: [HolidayDto] })
  holidays(@Query() query: HolidaysQueryDto): Promise<HolidayDto[]> {
    return this.closures.holidays(query.includeMinor);
  }

  @AdminOnly()
  @ApiProblems(404, 502)
  @Post('holidays/:key')
  @ApiOperation({
    summary:
      'Close the studio for a holiday every year: one closure per day of the next ten years, and more as years pass. Closing it again adds nothing',
  })
  @ZodResponse({ status: 201, type: HolidayDto })
  closeHoliday(@Param() params: HolidayKeyParamDto): Promise<HolidayDto> {
    return this.closures.closeHoliday(params.key);
  }

  @AdminOnly()
  @ApiProblems(404)
  @Delete('holidays/:key')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Stop closing the studio for a holiday: removes its closures in every year',
  })
  @ApiNoContentResponse()
  async openHoliday(@Param() params: HolidayKeyParamDto): Promise<void> {
    await this.closures.openHoliday(params.key);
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
