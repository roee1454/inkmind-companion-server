import { Injectable } from '@nestjs/common';
import type { OAuthClient } from '../../../generated/prisma/client.js';
import {
  generateToken,
  hashToken,
} from '../../../platform/common/crypto/token.util.js';
import { pkceMatches } from '../../../platform/common/crypto/pkce.util.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AccessTokensService } from '../access-tokens/access-tokens.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import {
  CODE_TTL_MS,
  OAUTH_TOKEN_DAYS,
  connectionName,
  isAllowedRedirectUri,
} from './oauth.rules.js';
import type { Approval, AuthorizeParams, TokenRequest } from './oauth.dto.js';

/** A failure in the shape RFC 6749 §5.2 gives the client; it is not a problem+json body. */
export class OAuthError extends Error {
  constructor(
    readonly error: 'invalid_request' | 'invalid_client' | 'invalid_grant',
    readonly description: string,
  ) {
    super(description);
  }
}

const DEFAULT_CLIENT_NAME = 'עוזר AI';

/**
 * The OAuth 2.1 side of the MCP endpoint, so an AI chat app can be connected by signing in instead of pasting a token.
 * A member approves, the client exchanges the code, and the result is an ordinary access token (the same row the app
 * lists and revokes), so the MCP guard needs no second way to authenticate.
 */
@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokensService,
  ) {}

  async registerClient(
    name: string | undefined,
    redirectUris: string[],
  ): Promise<OAuthClient> {
    if (!redirectUris.every(isAllowedRedirectUri)) {
      throw new OAuthError('invalid_request', 'redirect_uri is not allowed');
    }
    return this.prisma.oAuthClient.create({
      data: {
        clientId: generateToken(),
        name: name ?? DEFAULT_CLIENT_NAME,
        redirectUris,
      },
    });
  }

  /** The client behind a request to authorize, or null when it is unknown or the address is not one it registered. */
  async clientFor(
    params: Pick<AuthorizeParams, 'client_id' | 'redirect_uri'>,
  ): Promise<OAuthClient | null> {
    const client = await this.prisma.oAuthClient.findUnique({
      where: { clientId: params.client_id },
    });
    return client?.redirectUris.includes(params.redirect_uri) ? client : null;
  }

  /** Mints the code for a member's approval and returns the address to send the browser to. */
  async approve(
    actor: AuthUser,
    params: Approval,
    now = new Date(),
  ): Promise<string> {
    const client = await this.clientFor(params);
    if (!client) throw domainError('oauth_client_invalid');
    const code = generateToken();
    await this.prisma.oAuthCode.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    await this.prisma.oAuthCode.create({
      data: {
        codeHash: hashToken(code),
        clientId: client.id,
        staffId: actor.id,
        redirectUri: params.redirect_uri,
        codeChallenge: params.code_challenge,
        access: params.access,
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    });
    const url = new URL(params.redirect_uri);
    url.searchParams.set('code', code);
    if (params.state) url.searchParams.set('state', params.state);
    return url.toString();
  }

  /** Trades a code for an access token. A code works once, within a minute, for the client and address it was made for. */
  async exchange(
    request: TokenRequest,
    now = new Date(),
  ): Promise<{ access_token: string; expires_in: number }> {
    const row = await this.prisma.oAuthCode.findUnique({
      where: { codeHash: hashToken(request.code) },
      include: { client: true, staff: true },
    });
    if (
      !row ||
      row.client.clientId !== request.client_id ||
      row.redirectUri !== request.redirect_uri ||
      row.expiresAt.getTime() <= now.getTime() ||
      !pkceMatches(request.code_verifier, row.codeChallenge)
    ) {
      throw new OAuthError('invalid_grant', 'the code is not valid');
    }
    const { count } = await this.prisma.oAuthCode.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: now },
    });
    if (count === 0) throw new OAuthError('invalid_grant', 'the code was used');
    if (!row.staff.active) {
      throw new OAuthError('invalid_grant', 'the member is inactive');
    }
    const created = await this.accessTokens.create(
      row.staff,
      {
        name: connectionName(row.client.name, now),
        expiresInDays: OAUTH_TOKEN_DAYS,
        access: row.access,
      },
      now,
    );
    return {
      access_token: created.token,
      expires_in: OAUTH_TOKEN_DAYS * 24 * 60 * 60,
    };
  }
}
