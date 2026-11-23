import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { PolicySettingsDto, UpdatePolicySettingsDto } from './policy.dto.js';
import { PolicyService } from './policy.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/policy')
export class PolicyController {
  constructor(private readonly policy: PolicyService) {}

  @Get()
  @ZodResponse({ status: 200, type: PolicySettingsDto })
  get(): Promise<PolicySettingsDto> {
    return this.policy.get();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ZodResponse({
    status: 200,
    type: PolicySettingsDto,
    description:
      'Only the fields sent are changed. A required deposit needs an amount above 0.',
  })
  update(@Body() dto: UpdatePolicySettingsDto): Promise<PolicySettingsDto> {
    return this.policy.update(dto);
  }
}
