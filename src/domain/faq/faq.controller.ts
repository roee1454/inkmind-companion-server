import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { FaqDto, FaqInputDto } from './faq.dto.js';
import { FaqService } from './faq.service.js';

@ApiTags('faq')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('faq')
export class FaqController {
  constructor(private readonly faq: FaqService) {}

  @Get()
  @ZodResponse({ status: 200, type: [FaqDto], description: 'Newest first' })
  list(): Promise<FaqDto[]> {
    return this.faq.list();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Post()
  @ZodResponse({ status: 201, type: FaqDto })
  create(@Body() dto: FaqInputDto): Promise<FaqDto> {
    return this.faq.create(dto);
  }

  @AdminOnly()
  @ApiProblems(400, 404)
  @Put(':id')
  @ZodResponse({ status: 200, type: FaqDto })
  update(@Param('id') id: string, @Body() dto: FaqInputDto): Promise<FaqDto> {
    return this.faq.update(id, dto);
  }

  @AdminOnly()
  @ApiProblems(404)
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string): Promise<void> {
    await this.faq.remove(id);
  }
}
