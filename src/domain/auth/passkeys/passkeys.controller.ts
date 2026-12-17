import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiNoContentResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodResponse, ZodValidationException } from 'nestjs-zod';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { Public } from '../../../platform/common/auth/public.decorator.js';
import { SessionDto } from '../auth.dto.js';
import { WebSessionDelivery } from '../web-session.service.js';
import {
  PasskeyDto,
  PasskeyListDto,
  PasskeyLoginOptionsDto,
  PasskeyLoginOptionsRequestDto,
  passkeyLoginOptionsRequestSchema,
  PasskeyLoginVerifyDto,
  PasskeyRegisterOptionsDto,
  PasskeyRegisterVerifyDto,
} from './passkeys.dto.js';
import { PasskeysService } from './passkeys.service.js';

const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('auth')
@Controller('auth/passkeys')
export class PasskeysController {
  constructor(
    private readonly passkeys: PasskeysService,
    private readonly delivery: WebSessionDelivery,
  ) {}

  @ApiProblems(401, 503)
  @ApiBearerAuth()
  @Post('register/options')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: PasskeyRegisterOptionsDto,
    description: 'Options for creating a passkey on this device',
  })
  registerOptions(
    @CurrentUser() user: AuthUser,
  ): Promise<PasskeyRegisterOptionsDto> {
    return this.passkeys.registerOptions(user);
  }

  @ApiProblems(400, 401, 503)
  @ApiBearerAuth()
  @Post('register/verify')
  @ZodResponse({
    status: 201,
    type: PasskeyDto,
    description: 'The passkey was saved',
  })
  registerVerify(
    @CurrentUser() user: AuthUser,
    @Body() dto: PasskeyRegisterVerifyDto,
  ): Promise<PasskeyDto> {
    return this.passkeys.registerVerify(user, dto);
  }

  @ApiProblems(429, 503)
  @Public()
  @Throttle(STRICT)
  @Post('login/options')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: PasskeyLoginOptionsDto,
    description: 'Options for signing in with a passkey, and the challenge id',
  })
  @ApiBody({ type: PasskeyLoginOptionsRequestDto, required: false })
  loginOptions(@Body() body: unknown): Promise<PasskeyLoginOptionsDto> {
    // The body is optional: a client without a saved credential id sends none.
    const parsed = passkeyLoginOptionsRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new ZodValidationException(parsed.error);
    return this.passkeys.loginOptions(parsed.data);
  }

  @ApiProblems(400, 401, 429, 503)
  @Public()
  @Throttle(STRICT)
  @Post('login/verify')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description:
      'Access and refresh tokens. A web client (`X-Client: web`) gets the refresh token as a cookie.',
  })
  async loginVerify(
    @Body() dto: PasskeyLoginVerifyDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.delivery.deliver(
      await this.passkeys.loginVerify(dto, userAgent),
      this.delivery.isWeb(client),
      res,
    );
  }

  @ApiProblems(401)
  @ApiBearerAuth()
  @Get()
  @ZodResponse({
    status: 200,
    type: PasskeyListDto,
    description: "The caller's passkeys",
  })
  list(@CurrentUser() user: AuthUser): Promise<PasskeyListDto> {
    return this.passkeys.list(user);
  }

  @ApiProblems(401, 404)
  @ApiBearerAuth()
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'The passkey no longer signs in' })
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<void> {
    return this.passkeys.revoke(user, id);
  }
}
