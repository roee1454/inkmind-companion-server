import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { Public } from '../../platform/common/auth/public.decorator.js';
import {
  BootstrapDto,
  BootstrapStatusDto,
  InviteAcceptDto,
  InviteVerifyDto,
  InviteVerifyResultDto,
  LoginDto,
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
  RefreshDto,
  SessionDto,
  SessionStaffDto,
} from './auth.dto.js';
import { AuthService } from './auth.service.js';

/** Credential endpoints are limited per client address; the limit is off in tests. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('bootstrap-status')
  @ZodResponse({
    status: 200,
    type: BootstrapStatusDto,
    description: 'True until the first owner account exists',
  })
  async bootstrapStatus(): Promise<BootstrapStatusDto> {
    return { needsBootstrap: await this.auth.needsBootstrap() };
  }

  @ApiProblems(400, 409, 429)
  @Public()
  @Throttle(STRICT)
  @Post('bootstrap')
  @ZodResponse({
    status: 201,
    type: SessionDto,
    description: 'First owner created and signed in',
  })
  bootstrap(
    @Body() dto: BootstrapDto,
    @Headers('user-agent') userAgent?: string,
  ): Promise<SessionDto> {
    return this.auth.bootstrap(dto, userAgent);
  }

  @ApiProblems(400, 401, 429)
  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'Access and refresh tokens',
  })
  login(
    @Body() dto: LoginDto,
    @Headers('user-agent') userAgent?: string,
  ): Promise<SessionDto> {
    return this.auth.login(dto.email, dto.password, userAgent);
  }

  @ApiProblems(401)
  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Spend a refresh token for a new pair. Each refresh token works once.',
  })
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'New access and refresh tokens',
  })
  refresh(
    @Body() dto: RefreshDto,
    @Headers('user-agent') userAgent?: string,
  ): Promise<SessionDto> {
    return this.auth.refresh(dto.refreshToken, userAgent);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Session ended (also when the token was unknown)',
  })
  async logout(@Body() dto: RefreshDto): Promise<void> {
    await this.auth.logout(dto.refreshToken);
  }

  @ApiProblems(401)
  @ApiBearerAuth()
  @Get('me')
  @ZodResponse({
    status: 200,
    type: SessionStaffDto,
    description: 'The signed-in staff member',
  })
  me(@CurrentUser() user: AuthUser): Promise<SessionStaffDto> {
    return this.auth.me(user);
  }

  @ApiProblems(400, 429)
  @Public()
  @Throttle(STRICT)
  @Post('password-reset/request')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Always answers 204, whether or not the email has an account',
  })
  @ApiNoContentResponse({
    description: 'A reset mail was sent if the account exists',
  })
  async requestPasswordReset(
    @Body() dto: PasswordResetRequestDto,
  ): Promise<void> {
    await this.auth.requestPasswordReset(dto.email);
  }

  @ApiProblems(400, 429)
  @Public()
  @Throttle(STRICT)
  @Post('password-reset/confirm')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Password changed and every session ended',
  })
  async confirmPasswordReset(
    @Body() dto: PasswordResetConfirmDto,
  ): Promise<void> {
    await this.auth.confirmPasswordReset(dto);
  }

  @ApiProblems(400, 429)
  @Public()
  @Throttle(STRICT)
  @Post('invite/verify')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: InviteVerifyResultDto,
    description: 'Whether the invite token can still be accepted',
  })
  verifyInvite(@Body() dto: InviteVerifyDto): Promise<InviteVerifyResultDto> {
    return this.auth.verifyInvite(dto.token);
  }

  @ApiProblems(400, 404, 410, 429)
  @Public()
  @Throttle(STRICT)
  @Post('invite/accept')
  @ZodResponse({
    status: 201,
    type: SessionDto,
    description: 'Invite accepted; the new member is signed in',
  })
  acceptInvite(
    @Body() dto: InviteAcceptDto,
    @Headers('user-agent') userAgent?: string,
  ): Promise<SessionDto> {
    return this.auth.acceptInvite(dto, userAgent);
  }
}
