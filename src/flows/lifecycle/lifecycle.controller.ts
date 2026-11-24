import { Controller, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { LifecycleService } from './lifecycle.service.js';

const tickQuerySchema = z.object({
  /** Report what a tick would do, without sending or writing anything. */
  dryRun: z.enum(['true', 'false']).default('false'),
  /** Simulate another moment. */
  now: z.iso.datetime().optional(),
});
class TickQueryDto extends createZodDto(tickQuerySchema) {}

const tickResultSchema = z.object({
  reminders3d: z.number().int(),
  reminders1d: z.number().int(),
  healingChecks: z.number().int(),
  stalledNudges: z.number().int(),
  projectFeedback: z.number().int(),
  consultationFollowups: z.number().int(),
  projectsLost: z.number().int(),
  pastCompleted: z.number().int(),
  stalePendingCancelled: z.number().int(),
  staffDigest: z.number().int(),
  reconciled: z.number().int(),
  total: z.number().int(),
  plan: z.array(z.record(z.string(), z.unknown())).optional(),
});
class TickResultDto extends createZodDto(tickResultSchema) {}

@ApiTags('lifecycle')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('lifecycle')
export class LifecycleController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @AdminOnly()
  @Post('tick')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Run the lifecycle tick now (it also runs every 15 minutes by itself)',
    description:
      'With dryRun=true nothing is sent or written and the plan is returned: what the tick would do at `now`.',
  })
  @ZodResponse({ status: 200, type: TickResultDto })
  tick(@Query() query: TickQueryDto) {
    return this.lifecycle.tick(query.now ? new Date(query.now) : new Date(), {
      dryRun: query.dryRun === 'true',
    });
  }
}
