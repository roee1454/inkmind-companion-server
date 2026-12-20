import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  OnboardingGapDto,
  SetupDto,
  SetupStepParamDto,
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

  @Get('setup')
  @ZodResponse({
    status: 200,
    type: SetupDto,
    description:
      'The studio setup steps in three stages, with what is done and what was skipped',
  })
  setup(@CurrentUser() user: AuthUser): Promise<SetupDto> {
    return this.onboarding.setup(user);
  }

  @Post('setup/steps/:stepId/skip')
  @HttpCode(200)
  @ApiProblems(400)
  @ZodResponse({
    status: 200,
    type: SetupDto,
    description: 'Skips a step of stage 2 or 3; stage 1 cannot be skipped',
  })
  skip(
    @CurrentUser() user: AuthUser,
    @Param() params: SetupStepParamDto,
  ): Promise<SetupDto> {
    return this.onboarding.skip(user, params.stepId);
  }

  @Post('setup/hide')
  @HttpCode(200)
  @ApiProblems(409)
  @ZodResponse({
    status: 200,
    type: SetupDto,
    description: 'Hides the setup card for good, once the bot is ready',
  })
  hide(@CurrentUser() user: AuthUser): Promise<SetupDto> {
    return this.onboarding.hide(user);
  }
}
