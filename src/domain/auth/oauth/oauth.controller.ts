import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { Public } from '../../../platform/common/auth/public.decorator.js';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import type { Env } from '../../../platform/config/env.schema.js';
import {
  ApproveDto,
  ApproveResultDto,
  RegisterClientDto,
  authorizeParamsSchema,
  tokenRequestSchema,
} from './oauth.dto.js';
import { errorPage, authorizePage } from './authorize-page.rules.js';
import { OAuthError, OAuthService } from './oauth.service.js';

const STRICT = { default: { limit: 20, ttl: 60_000 } };
const PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";

/**
 * Lets an AI chat app (Claude, ChatGPT) connect to `/v1/mcp` by signing in (OAuth 2.1 with PKCE and dynamic client
 * registration, as the MCP specification asks). Every route answers 404 until `MCP_ENABLED` and `PUBLIC_API_URL` are
 * set. The discovery documents sit at the host root, outside `/v1`.
 */
@Controller()
export class OAuthController {
  constructor(
    private readonly oauth: OAuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** The address clients know this server by, or a 404 when OAuth is not switched on. */
  private base(): string {
    const url = this.config.get('PUBLIC_API_URL', { infer: true });
    if (!this.config.get('MCP_ENABLED', { infer: true }) || !url) {
      throw new NotFoundException();
    }
    return url.replace(/\/+$/, '');
  }

  @Public()
  @ApiExcludeEndpoint()
  @Get([
    '.well-known/oauth-protected-resource',
    '.well-known/oauth-protected-resource/v1/mcp',
  ])
  protectedResource() {
    const base = this.base();
    return {
      resource: `${base}/v1/mcp`,
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
    };
  }

  @Public()
  @ApiExcludeEndpoint()
  @Get('.well-known/oauth-authorization-server')
  authorizationServer() {
    const base = this.base();
    return {
      issuer: base,
      authorization_endpoint: `${base}/v1/oauth/authorize`,
      token_endpoint: `${base}/v1/oauth/token`,
      registration_endpoint: `${base}/v1/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    };
  }

  /** The app's two typefaces, so the page looks like the app. Only these names are served. */
  @Public()
  @ApiExcludeEndpoint()
  @Get('oauth/fonts/:file')
  font(@Param('file') file: string, @Res() res: Response) {
    if (file !== 'heebo.ttf' && file !== 'secular-one.ttf') {
      throw new NotFoundException();
    }
    res
      .set({
        'Content-Type': 'font/ttf',
        'Cache-Control': 'public, max-age=604800',
      })
      .send(readFileSync(join(import.meta.dirname, 'fonts', file)));
  }

  @Public()
  @ApiExcludeEndpoint()
  @Throttle(STRICT)
  @Post('oauth/register')
  @HttpCode(201)
  async register(@Body() dto: RegisterClientDto, @Res() res: Response) {
    this.base();
    try {
      const client = await this.oauth.registerClient(
        dto.client_name,
        dto.redirect_uris,
      );
      res.status(201).json({
        client_id: client.clientId,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
      });
    } catch (e) {
      this.fail(res, e, 'invalid_redirect_uri');
    }
  }

  /** The sign-in (Google) and approval page. It is HTML, so it is not part of the API contract. */
  @Public()
  @ApiExcludeEndpoint()
  @Get('oauth/authorize')
  async authorize(
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    this.base();
    res.setHeader('Content-Security-Policy', PAGE_CSP).type('html');
    const parsed = authorizeParamsSchema.safeParse(query);
    const client = parsed.success
      ? await this.oauth.clientFor(parsed.data)
      : null;
    if (!parsed.success || !client) {
      res.status(400).send(errorPage());
      return;
    }
    res.send(authorizePage(client.name, JSON.stringify(parsed.data)));
  }

  /** Where Google sends the browser back to; the page reads the request it saved before leaving. */
  @Public()
  @ApiExcludeEndpoint()
  @Get('oauth/authorize/return')
  authorizeReturn(@Res() res: Response) {
    this.base();
    res
      .setHeader('Content-Security-Policy', PAGE_CSP)
      .setHeader('Cache-Control', 'no-store')
      .type('html')
      .send(authorizePage(null, null));
  }

  @ApiTags('oauth')
  @ApiBearerAuth()
  @ApiProblems(400, 401, 403)
  @AdminOnly()
  @Post('oauth/authorize/approve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Approve an AI app’s request to connect, as the signed-in member',
  })
  @ZodResponse({ status: 200, type: ApproveResultDto })
  async approve(
    @CurrentUser() user: AuthUser,
    @Body() dto: ApproveDto,
  ): Promise<ApproveResultDto> {
    this.base();
    return { redirectUrl: await this.oauth.approve(user, dto) };
  }

  @Public()
  @ApiExcludeEndpoint()
  @Throttle(STRICT)
  @Post('oauth/token')
  @HttpCode(200)
  async token(@Body() body: unknown, @Res() res: Response) {
    this.base();
    const parsed = tokenRequestSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }
    try {
      const token = await this.oauth.exchange(parsed.data);
      res
        .set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' })
        .json({ ...token, token_type: 'Bearer' });
    } catch (e) {
      this.fail(res, e);
    }
  }

  private fail(res: Response, e: unknown, code?: string): void {
    if (!(e instanceof OAuthError)) throw e;
    res
      .status(400)
      .json({ error: code ?? e.error, error_description: e.description });
  }
}
