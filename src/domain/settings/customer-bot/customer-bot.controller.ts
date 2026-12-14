import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { CustomerBotSettingsDto, UpdateCustomerBotSettingsDto } from './customer-bot.dto.js';
import { CustomerBotSettingsService } from './customer-bot.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/customer-bot')
export class CustomerBotSettingsController {
  constructor(private readonly service: CustomerBotSettingsService) {}

  @Get()
  @ZodResponse({ status: 200, type: CustomerBotSettingsDto })
  get() {
    return this.service.get();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ZodResponse({
    status: 200,
    type: CustomerBotSettingsDto,
    description: 'Only the fields sent are changed (and only the texts sent, of `botTexts`). The nudge must come before the abandon, and hold reminders before the hold ends.',
  })
  update(@Body() dto: UpdateCustomerBotSettingsDto) {
    return this.service.update(dto);
  }
}
