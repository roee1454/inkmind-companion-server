import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import {
  ProjectPolicySettingsDto,
  UpdateProjectPolicySettingsDto,
} from './project-policy.dto.js';
import { ProjectPolicyService } from './project-policy.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/project-policy')
export class ProjectPolicyController {
  constructor(private readonly policy: ProjectPolicyService) {}

  @Get()
  @ZodResponse({
    status: 200,
    type: ProjectPolicySettingsDto,
    description: 'What the studio decided; null means not decided yet',
  })
  get(): Promise<ProjectPolicySettingsDto> {
    return this.policy.get();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ZodResponse({
    status: 200,
    type: ProjectPolicySettingsDto,
    description: 'Fields left out stay as they are; null clears a decision',
  })
  update(
    @Body() dto: UpdateProjectPolicySettingsDto,
  ): Promise<ProjectPolicySettingsDto> {
    return this.policy.update(dto);
  }
}
