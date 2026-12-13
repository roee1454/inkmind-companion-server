import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { AccessTokensService } from '../../domain/auth/access-tokens/access-tokens.service.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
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
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw domainError('unauthorized');
    const found = await this.tokens.authenticate(token);
    if (!found) throw domainError('token_invalid');
    request.user = found.user;
    return true;
  }
}
