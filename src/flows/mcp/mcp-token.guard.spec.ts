import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import type { AccessTokensService } from '../../domain/auth/access-tokens/access-tokens.service.js';
import type { Env } from '../../platform/config/env.schema.js';
import { McpTokenGuard } from './mcp-token.guard.js';

const context = (authorization?: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
    }),
  }) as ExecutionContext;

const guard = (enabled: boolean) =>
  new McpTokenGuard(
    { authenticate: async () => null } as unknown as AccessTokensService,
    { get: () => enabled } as unknown as ConfigService<Env, true>,
  );

describe('McpTokenGuard', () => {
  it('answers 503 while MCP_ENABLED is off, before looking at the token', async () => {
    await expect(
      guard(false).canActivate(context('Bearer ink_x')),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('answers 401 for a missing or unknown token when on', async () => {
    await expect(guard(true).canActivate(context())).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      guard(true).canActivate(context('Bearer ink_x')),
    ).rejects.toMatchObject({ status: 401 });
  });
});
