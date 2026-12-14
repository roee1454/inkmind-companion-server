import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { WaitlistDto } from './waitlist.dto.js';
import { WaitlistService } from './waitlist.service.js';

/** Who waits for a slot (docs/bot-spec/05, W11): every entry is shown to staff. */
@ApiTags('waitlist')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get()
  @ApiOperation({ summary: 'Entries waiting or offered a slot, in line order' })
  @ZodResponse({ status: 200, type: WaitlistDto })
  list() {
    return this.waitlist.forStaff();
  }
}
