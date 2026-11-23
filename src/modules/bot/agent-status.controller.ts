import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  ActiveAgentPoliciesDto,
  TestAiConnectionDto,
  TestAiConnectionResultDto,
} from './agent-status.dto.js';
import { AgentStatusService } from './agent-status.service.js';

/** Next to the AI settings, but owned by the bot: it needs the agent config and the model. */
@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/ai')
export class AgentStatusController {
  constructor(private readonly status: AgentStatusService) {}

  @Get('active-policies')
  @ApiOperation({
    summary: 'The studio policies the bot follows on its next turn',
  })
  @ZodResponse({ status: 200, type: ActiveAgentPoliciesDto })
  activePolicies(): Promise<ActiveAgentPoliciesDto> {
    return this.status.activePolicies();
  }

  @AdminOnly()
  @Post('test-connection')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Check that the model answers, with the values on screen',
    description: 'A real call to the model: a few tokens.',
  })
  @ApiProblems(400, 502)
  @ZodResponse({ status: 200, type: TestAiConnectionResultDto })
  testConnection(
    @Body() dto: TestAiConnectionDto,
  ): Promise<TestAiConnectionResultDto> {
    return this.status.testConnection(dto);
  }
}
