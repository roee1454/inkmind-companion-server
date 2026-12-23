import { Controller, Delete, HttpCode, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { WaitlistRemoval } from './removal.service.js';

/** The list itself is read in `domain/waitlist`; leaving it runs the waitlist machine, so it is the engine's. */
@ApiTags('waitlist')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('waitlist')
export class WaitlistRemovalController {
  constructor(private readonly removal: WaitlistRemoval) {}

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'WaitlistController_remove',
    summary: 'Take an entry off the waitlist',
    description:
      'Nothing is sent to the customer. A slot the entry was offered passes to the next in line. 409 `waitlist_entry_not_waiting` when the entry already left the list.',
  })
  @ApiProblems(404, 409)
  async remove(@Param('id') id: string, @CurrentUser() staff: AuthUser): Promise<void> {
    await this.removal.byStaff(id, staff.id);
  }
}
