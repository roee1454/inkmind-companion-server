import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  ChecklistDto,
  ChecklistItemParamDto,
  OnboardingGapDto,
} from './onboarding.dto.js';
import { OnboardingService } from './onboarding.service.js';

@ApiTags('onboarding')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('gaps')
  @ZodResponse({
    status: 200,
    type: [OnboardingGapDto],
    description:
      'What is still missing for the signed-in member; empty means onboarding can complete',
  })
  gaps(@CurrentUser() user: AuthUser): Promise<OnboardingGapDto[]> {
    return this.onboarding.gaps(user);
  }

  @Post('complete')
  @HttpCode(204)
  @ApiProblems(409)
  @ApiNoContentResponse({ description: 'Onboarding marked complete' })
  async complete(@CurrentUser() user: AuthUser): Promise<void> {
    await this.onboarding.complete(user);
  }

  @Get('checklist')
  @ZodResponse({ status: 200, type: ChecklistDto })
  checklist(): Promise<ChecklistDto> {
    return this.onboarding.checklist();
  }

  @Post('checklist/items/:itemId/dismiss')
  @HttpCode(200)
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: ChecklistDto })
  dismissItem(@Param() params: ChecklistItemParamDto): Promise<ChecklistDto> {
    return this.onboarding.dismissItem(params.itemId);
  }

  @Post('checklist/dismiss')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: ChecklistDto,
    description: 'Hides the whole checklist card for good',
  })
  dismissCard(): Promise<ChecklistDto> {
    return this.onboarding.dismissCard();
  }
}
