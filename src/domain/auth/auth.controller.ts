import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Env } from '../../platform/config/env.schema.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { Public } from '../../platform/common/auth/public.decorator.js';
import {
  BootstrapDto,
  CodeRequestDto,
  CodeRequestedDto,
  CodeVerifyDto,
  BootstrapStatusDto,
  InviteAcceptDto,
  InviteVerifyDto,
  InviteVerifyResultDto,
  RefreshDto,
  SessionDto,
  SessionStaffDto,
} from './auth.dto.js';
import { AuthService } from './auth.service.js';
import { REFRESH_TOKEN_TTL_MS } from './token.service.js';
import {
  REFRESH_COOKIE,
  isWebClient,
  readRefreshCookie,
  refreshCookieOptions,
} from './web-session.rules.js';

/** Credential endpoints are limited per client address; the limit is off in tests. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly webMode: boolean;
  private readonly cookie: ReturnType<typeof refreshCookieOptions>;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService<Env, true>,
  ) {
    const webOrigin = config.get('WEB_ORIGIN', { infer: true });
    this.webMode = webOrigin !== undefined;
    this.cookie = refreshCookieOptions(webOrigin);
  }

  /** A web client (`X-Client: web`) gets the refresh token as a cookie and never in the body. */
  private isWeb(client: string | undefined): boolean {
    return this.webMode && isWebClient(client);
  }

  private deliver(
    session: SessionDto,
    web: boolean,
    res: Response,
  ): SessionDto {
    if (!web) return session;
    const { refreshToken, ...rest } = session;
    if (refreshToken)
      res.cookie(REFRESH_COOKIE, refreshToken, {
        ...this.cookie,
        maxAge: REFRESH_TOKEN_TTL_MS,
      });
    return rest;
  }

  /** The cookie for a web client, the body for everyone else. */
  private refreshTokenOf(
    web: boolean,
    body: RefreshDto,
    cookieHeader: string | undefined,
  ): string {
    const token = web ? readRefreshCookie(cookieHeader) : body.refreshToken;
    if (!token)
      throw domainError(web ? 'refresh_invalid' : 'refresh_token_required');
    return token;
  }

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
  @Post('bootstrap/code')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Mail a code to the address that will own the studio',
    description: 'Only while no staff account exists.',
  })
  @ZodResponse({
    status: 202,
    type: CodeRequestedDto,
    description: 'Code mailed',
  })
  requestBootstrapCode(@Body() dto: CodeRequestDto): Promise<CodeRequestedDto> {
    return this.auth.requestBootstrapCode(dto.email);
  }

  @ApiProblems(400, 401, 409, 429)
  @Public()
  @Throttle(STRICT)
  @Post('bootstrap')
  @ZodResponse({
    status: 201,
    type: SessionDto,
    description: 'First owner created and signed in',
  })
  async bootstrap(
    @Body() dto: BootstrapDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.deliver(
      await this.auth.bootstrap(dto, userAgent),
      this.isWeb(client),
      res,
    );
  }

  @ApiProblems(400, 429)
  @Public()
  @Throttle(STRICT)
  @Post('code')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Mail a sign-in code',
    description:
      'Answers the same for every address, account or not. The code is mailed only to a member who can sign in.',
  })
  @ZodResponse({
    status: 202,
    type: CodeRequestedDto,
    description: 'Request accepted',
  })
  requestCode(@Body() dto: CodeRequestDto): Promise<CodeRequestedDto> {
    return this.auth.requestCode(dto.email);
  }

  @ApiProblems(400, 401, 429)
  @Public()
  @Throttle(STRICT)
  @Post('code/verify')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'Access and refresh tokens',
  })
  async verifyCode(
    @Body() dto: CodeVerifyDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.deliver(
      await this.auth.verifyCode(dto.email, dto.code, userAgent),
      this.isWeb(client),
      res,
    );
  }

  @ApiProblems(401)
  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Spend a refresh token for a new pair. Each refresh token works once.',
    description:
      'A web client sends `X-Client: web` and an empty object: the token travels in the `httpOnly` cookie and the response carries no `refreshToken`.',
  })
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'New access and refresh tokens',
  })
  async refresh(
    @Body() dto: RefreshDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    const web = this.isWeb(client);
    return this.deliver(
      await this.auth.refresh(this.refreshTokenOf(web, dto, cookie), userAgent),
      web,
      res,
    );
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Session ended (also when the token was unknown)',
  })
  async logout(
    @Body() dto: RefreshDto,
    @Headers('x-client') client: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const web = this.isWeb(client);
    const token = this.refreshTokenOf(web, dto, cookie);
    if (web) res.clearCookie(REFRESH_COOKIE, this.cookie);
    await this.auth.logout(token);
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
  async acceptInvite(
    @Body() dto: InviteAcceptDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.deliver(
      await this.auth.acceptInvite(dto, userAgent),
      this.isWeb(client),
      res,
    );
  }
}
