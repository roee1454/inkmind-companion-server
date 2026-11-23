import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import {
  generateToken,
  hashToken,
} from '../../platform/common/crypto/token.util.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { AccessTokenPayload } from '../../platform/common/auth/jwt-auth.guard.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A token rotated this recently is a concurrent retry (flaky network), not theft. */
const REUSE_GRACE_MS = 10_000;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Short-lived access JWTs plus opaque refresh tokens stored hashed. A refresh token is single use:
 * each refresh returns a new one in the same family. Presenting an already-used token outside the
 * grace window means it leaked, so the whole family is revoked.
 */
@Injectable()
export class TokenService implements OnModuleInit {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly bus: EventBus,
  ) {}

  /** A deactivated member, or one whose password an admin set, is signed out everywhere. */
  onModuleInit(): void {
    const revoke = async ({ staffId }: { staffId: string }) => {
      await this.revokeAllForStaff(staffId);
    };
    this.bus.on('staff.deactivated', revoke);
    this.bus.on('staff.password-set', revoke);
  }

  async issue(
    staffId: string,
    userAgent?: string,
    familyId: string = randomUUID(),
  ): Promise<IssuedTokens> {
    const refreshToken = generateToken();
    await this.prisma.refreshToken.create({
      data: {
        staffId,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        userAgent: userAgent?.slice(0, 300),
      },
    });
    return {
      accessToken: await this.signAccess(staffId),
      refreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  /** Spends `refreshToken` and returns the staff id with a fresh pair. */
  async rotate(
    refreshToken: string,
    userAgent?: string,
  ): Promise<{ staffId: string; tokens: IssuedTokens }> {
    const invalid = () =>
      domainError(401, 'refresh_invalid', 'ההתחברות פגה. יש להתחבר מחדש.');
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (!row || row.expiresAt.getTime() < Date.now()) throw invalid();

    if (row.revokedAt) {
      if (Date.now() - row.revokedAt.getTime() > REUSE_GRACE_MS)
        await this.revokeFamily(row.familyId);
      throw invalid();
    }
    // The update only matches while the token is still unspent, so two concurrent refreshes cannot both win.
    const won = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (won.count !== 1) throw invalid();

    return {
      staffId: row.staffId,
      tokens: await this.issue(row.staffId, userAgent, row.familyId),
    };
  }

  /** Ends the session the token belongs to. Unknown tokens are ignored (logout is idempotent). */
  async revoke(refreshToken: string): Promise<void> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  revokeAllForStaff(staffId: string): Promise<unknown> {
    return this.prisma.refreshToken.updateMany({
      where: { staffId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private revokeFamily(familyId: string): Promise<unknown> {
    return this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private signAccess(staffId: string): Promise<string> {
    const payload: AccessTokenPayload = { sub: staffId };
    return this.jwt.signAsync(payload);
  }
}
