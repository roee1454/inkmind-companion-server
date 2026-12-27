import { Injectable } from '@nestjs/common';
import type {
  AccessToken,
  McpAccess,
} from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import {
  generateToken,
  hashToken,
} from '../../../platform/common/crypto/token.util.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type {
  AccessTokenDto,
  CreateAccessTokenDto,
  CreatedAccessTokenDto,
} from './access-tokens.dto.js';

/** Marks the token's kind in a config file or a leaked log line. */
const TOKEN_PREFIX = 'ink_';
const DAY_MS = 24 * 60 * 60 * 1000;
/** `lastUsedAt` is written at most this often, so a busy client does not write on every call. */
const LAST_USED_GRANULARITY_MS = 60_000;

const toDto = (row: AccessToken): AccessTokenDto => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  access: row.access,
  expiresAt: row.expiresAt?.toISOString() ?? null,
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/**
 * Personal access tokens for the MCP endpoint. A token acts as its owner: `authenticate` returns the same `AuthUser`
 * the JWT guard builds, read fresh from the staff row, so a deactivated member or a changed role applies at once.
 */
@Injectable()
export class AccessTokensService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    actor: AuthUser,
    dto: CreateAccessTokenDto,
    now = new Date(),
  ): Promise<CreatedAccessTokenDto> {
    const token = TOKEN_PREFIX + generateToken();
    const row = await this.prisma.accessToken.create({
      data: {
        staffId: actor.id,
        name: dto.name,
        prefix: token.slice(0, TOKEN_PREFIX.length + 4),
        tokenHash: hashToken(token),
        access: dto.access,
        expiresAt: dto.expiresInDays
          ? new Date(now.getTime() + dto.expiresInDays * DAY_MS)
          : null,
      },
    });
    return { ...toDto(row), token };
  }

  /** The caller's own tokens, newest first. */
  async list(actor: AuthUser): Promise<AccessTokenDto[]> {
    const rows = await this.prisma.accessToken.findMany({
      where: { staffId: actor.id },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toDto);
  }

  async revoke(actor: AuthUser, id: string, now = new Date()): Promise<void> {
    const { count } = await this.prisma.accessToken.updateMany({
      where: { id, staffId: actor.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (count === 0) throw domainError('access_token_not_found');
  }

  /** The member behind a token, or null for a token that is unknown, revoked, expired or whose member is inactive. */
  async authenticate(
    token: string,
    now = new Date(),
  ): Promise<{
    user: AuthUser;
    access: McpAccess;
    tokenId: string;
  } | null> {
    if (!token.startsWith(TOKEN_PREFIX)) return null;
    const row = await this.prisma.accessToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        staff: {
          select: {
            id: true,
            role: true,
            name: true,
            email: true,
            active: true,
          },
        },
      },
    });
    if (!row || row.revokedAt) return null;
    if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return null;
    if (!row.staff.active) return null;
    if (
      !row.lastUsedAt ||
      now.getTime() - row.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS
    ) {
      await this.prisma.accessToken.update({
        where: { id: row.id },
        data: { lastUsedAt: now },
      });
    }
    const { active: _active, ...user } = row.staff;
    return { user, access: row.access, tokenId: row.id };
  }
}
