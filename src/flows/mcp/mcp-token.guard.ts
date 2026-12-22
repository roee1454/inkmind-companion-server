import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AccessTokensService } from '../../domain/auth/access-tokens/access-tokens.service.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { McpActor } from '../../platform/mcp/registration.tools.js';
import type { Env } from '../../platform/config/env.schema.js';

/** Authenticates `/mcp` with a personal access token, not a session JWT, and applies the `MCP_ENABLED` switch first. */
@Injectable()
export class McpTokenGuard implements CanActivate {
  constructor(
    private readonly tokens: AccessTokensService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.config.get('MCP_ENABLED', { infer: true })) {
      throw domainError('mcp_disabled');
    }
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: McpActor }>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      this.pointToSignIn(http.getResponse<Response>());
      throw domainError('unauthorized');
    }
    const found = await this.tokens.authenticate(token);
    if (!found) {
      this.pointToSignIn(http.getResponse<Response>());
      throw domainError('token_invalid');
    }
    request.user = { ...found.user, access: found.access };
    return true;
  }

  /** Tells an MCP client where to sign in (RFC 9728), so it can start OAuth itself. Only when OAuth is switched on. */
  private pointToSignIn(response: Response): void {
    const base = this.config.get('PUBLIC_API_URL', { infer: true });
    if (!base) return;
    response.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${base.replace(/\/+$/, '')}/.well-known/oauth-protected-resource"`,
    );
  }
}
