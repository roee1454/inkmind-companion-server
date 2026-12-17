import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import type { AccessTokensService } from '../../domain/auth/access-tokens/access-tokens.service.js';
import type { Env } from '../../platform/config/env.schema.js';
import { McpTokenGuard } from './mcp-token.guard.js';

const context = (
  authorization?: string,
  headers: Record<string, string> = {},
) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: { authorization } }),
      getResponse: () => ({
        setHeader: (name: string, value: string) => (headers[name] = value),
      }),
    }),
  }) as ExecutionContext;

const guard = (enabled: boolean, publicApiUrl?: string) =>
  new McpTokenGuard(
    { authenticate: async () => null } as unknown as AccessTokensService,
    {
      get: (key: string) => (key === 'MCP_ENABLED' ? enabled : publicApiUrl),
    } as unknown as ConfigService<Env, true>,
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

  it('points an unauthenticated client to the sign-in when OAuth is on', async () => {
    const headers: Record<string, string> = {};
    await expect(
      guard(true, 'https://api.example/').canActivate(
        context(undefined, headers),
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(headers['WWW-Authenticate']).toBe(
      'Bearer resource_metadata="https://api.example/.well-known/oauth-protected-resource"',
    );
  });
});
