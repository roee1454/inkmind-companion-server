import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Redirect,
  Res,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { Public } from '../../../platform/common/auth/public.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { SessionDto } from '../auth.dto.js';
import { WebSessionDelivery } from '../web-session.service.js';
import {
  GoogleExchangeDto,
  GoogleStartDto,
  GoogleStartResultDto,
} from './google-signin.dto.js';
import { GoogleSignInService } from './google-signin.service.js';

const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth/google')
export class GoogleSignInController {
  constructor(
    private readonly google: GoogleSignInService,
    private readonly delivery: WebSessionDelivery,
  ) {}

  @ApiProblems(400, 429, 503)
  @Public()
  @Throttle(STRICT)
  @Post('start')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Begin a Google sign-in',
    description:
      'Returns the consent page to open. Google comes back to the API, which sends the browser to the web app’s `/auth/google` page (or `inkmind-auth://google` for `returnTo: app`, or `/v1/oauth/authorize/return` on the API for `returnTo: oauth`) with a one-time `code`, or an `error`: `cancelled`, `not_invited`, `not_set_up`, `invite_expired`, `account_inactive`, `google_account_mismatch`, `email_not_verified`, `invalid_state`, `google_error`.',
  })
  @ZodResponse({ status: 200, type: GoogleStartResultDto })
  start(@Body() dto: GoogleStartDto): GoogleStartResultDto {
    return this.google.start(dto.codeChallenge, dto.returnTo);
  }

  @Public()
  @ApiExcludeEndpoint()
  @Get('callback')
  @Redirect()
  async callback(
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ): Promise<{ url: string; statusCode: number }> {
    return {
      url: await this.google.callback({ code, state, error }),
      statusCode: 302,
    };
  }

  @ApiProblems(400, 401, 429)
  @Public()
  @Throttle(STRICT)
  @Post('exchange')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Trade the one-time code of a Google sign-in for a session',
    description:
      'With the PKCE verifier of the `start` call. A web client (`X-Client: web`) gets the refresh token as a cookie.',
  })
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'Access and refresh tokens',
  })
  async exchange(
    @Body() dto: GoogleExchangeDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.delivery.deliver(
      await this.google.exchange(dto.code, dto.codeVerifier, userAgent),
      this.delivery.isWeb(client),
      res,
    );
  }
}
