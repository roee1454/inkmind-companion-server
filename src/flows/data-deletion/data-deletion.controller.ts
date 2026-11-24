import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  DeleteImpactResultDto,
  DeleteResultDto,
  DeleteTargetDto,
  ImpactTargetDto,
} from './data-deletion.dto.js';
import type { DeleteImpactResult, DeleteResult } from './data-deletion.dto.js';
import { DataDeletionService } from './data-deletion.service.js';

@ApiTags('database')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('database')
export class DataDeletionController {
  constructor(private readonly deletion: DataDeletionService) {}

  @Get('delete-impact')
  @ApiOperation({
    operationId: 'DatabaseController_impact',
    summary: 'What deleting a record would take with it, and what blocks it',
    description:
      'Derived from the database foreign keys. Always answers 200: `status` says whether the record exists and may be deleted by the caller.',
  })
  @ZodResponse({ status: 200, type: DeleteImpactResultDto })
  impact(
    @Query() query: ImpactTargetDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeleteImpactResult> {
    return this.deletion.impact(query, actor);
  }

  @Post('delete')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'DatabaseController_delete',
    summary:
      'Delete a customer, appointment or conversation with everything that belongs to it',
    description:
      'Always answers 200 with a typed `status`; a refusal carries its `blocker`. Staff members are deleted through `DELETE /staff/{id}`.',
  })
  @ZodResponse({ status: 200, type: DeleteResultDto })
  delete(
    @Body() body: DeleteTargetDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeleteResult> {
    return this.deletion.delete(body, actor);
  }
}
