import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { LoginCodePurpose } from '../../../generated/prisma/client.js';
import {
  LOGIN_CODE_DIGITS,
  LOGIN_CODE_MAX_ATTEMPTS,
  LOGIN_CODE_RESEND_MS,
  LOGIN_CODE_TTL_MS,
  LOGIN_CODE_WINDOW_MS,
  checkSendAllowed,
  waitText,
} from './login-code.rules.js';

/** Rows older than this are of no use to the send limits and are deleted on the next issue. */
const KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Issues and checks the codes of `login_codes`. A row exists for every address that asks, account or not, so
 * the limits and the answers do not reveal which addresses have one; the caller mails the code only when there is
 * an account to mail it to.
 */
@Injectable()
export class LoginCodeService {
  private readonly key: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    // A plain hash of a 6-digit number can be reversed from a leaked table in seconds; a keyed one cannot.
    this.key = createHmac('sha256', config.get('JWT_SECRET', { infer: true }))
      .update('login-code')
      .digest();
  }

  /** Voids the address's earlier codes and returns a new one. Throws `code_rate_limited` past the send limits. */
  async issue(
    email: string,
    purpose: LoginCodePurpose,
  ): Promise<{ code: string; resendAfterSeconds: number }> {
    const now = new Date();
    const code = randomInt(10 ** LOGIN_CODE_DIGITS)
      .toString()
      .padStart(LOGIN_CODE_DIGITS, '0');
    await this.prisma.$transaction(async (tx) => {
      // Two simultaneous requests for one address must see each other's row before the limits are checked.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`login-code:${email}`}))`;
      await tx.loginCode.deleteMany({
        where: { createdAt: { lt: new Date(now.getTime() - KEEP_MS) } },
      });
      const recent = await tx.loginCode.findMany({
        where: {
          email,
          purpose,
          createdAt: { gt: new Date(now.getTime() - LOGIN_CODE_WINDOW_MS) },
        },
        select: { createdAt: true },
      });
      const verdict = checkSendAllowed(
        recent.map((r) => r.createdAt),
        now,
      );
      if (!verdict.allowed)
        throw domainError(
          'code_rate_limited',
          waitText(verdict.retryAfterSeconds),
        );
      await tx.loginCode.updateMany({
        where: { email, purpose, consumedAt: null },
        data: { consumedAt: now },
      });
      await tx.loginCode.create({
        data: {
          email,
          purpose,
          codeHash: this.hash(email, code),
          expiresAt: new Date(now.getTime() + LOGIN_CODE_TTL_MS),
        },
      });
    });
    return { code, resendAfterSeconds: LOGIN_CODE_RESEND_MS / 1000 };
  }

  /** Spends the address's current code when `code` is right. Wrong, expired, used and unknown all throw `code_invalid`. */
  async verify(
    email: string,
    purpose: LoginCodePurpose,
    code: string,
  ): Promise<void> {
    const invalid = () => domainError('code_invalid');
    const now = new Date();
    const row = await this.prisma.loginCode.findFirst({
      where: { email, purpose, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) throw invalid();
    // Counting first, in one statement, keeps parallel guesses within the limit.
    const counted = await this.prisma.loginCode.updateMany({
      where: {
        id: row.id,
        consumedAt: null,
        attempts: { lt: LOGIN_CODE_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count !== 1) throw invalid();
    if (!this.matches(row.codeHash, this.hash(email, code))) throw invalid();
    // Spending matches on `consumedAt` again, so two requests with the right code cannot both sign in.
    const spent = await this.prisma.loginCode.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (spent.count !== 1) throw invalid();
  }

  /** The address is part of the input, so the same code for two addresses gives two hashes. */
  private hash(email: string, code: string): string {
    return createHmac('sha256', this.key)
      .update(`${email}\n${code}`)
      .digest('hex');
  }

  private matches(stored: string, given: string): boolean {
    return timingSafeEqual(
      Buffer.from(stored, 'hex'),
      Buffer.from(given, 'hex'),
    );
  }
}
