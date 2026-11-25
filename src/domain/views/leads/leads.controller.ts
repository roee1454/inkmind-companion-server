import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { LeadDto } from './leads.dto.js';
import { LeadsService } from './leads.service.js';

@ApiTags('leads')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @ApiOperation({
    summary: 'The whole board at once (not paged: it is drawn as columns)',
  })
  @ZodResponse({
    status: 200,
    type: [LeadDto],
    description: 'Last updated first',
  })
  list(@CurrentUser() actor: AuthUser): Promise<LeadDto[]> {
    return this.leads.list(actor);
  }
}
