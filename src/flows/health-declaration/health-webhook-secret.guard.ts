import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Env } from '../../platform/config/env.schema.js';

/**
 * Whether the shared secret matches, in constant time. With no secret configured everything passes
 * (development); `requireSecret` turns that off for production, where an open webhook would let anyone
 * write medical notes onto customers.
 */
export function isValidHealthWebhookSecret(
  headerValue: string | null,
  expected: string,
  requireSecret = false,
): boolean {
  if (!expected) return !requireSecret;
  if (!headerValue) return false;
  const expectedBuf = Buffer.from(expected);
  const actualBuf = Buffer.from(headerValue);
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

/** The form's webhook is not a staff endpoint: it is secured by a shared secret in one of three headers instead of a session. */
@Injectable()
export class HealthWebhookSecretGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context.switchToHttp().getRequest<Request>();
    const header = (name: string) => {
      const value = headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    const secret =
      header('x-webhook-secret') ||
      header('x-health-webhook-secret') ||
      header('authorization')?.replace(/^Bearer\s+/i, '') ||
      null;
    const production =
      this.config.get('NODE_ENV', { infer: true }) === 'production';
    if (
      !isValidHealthWebhookSecret(
        secret,
        this.config.get('HEALTH_DECLARATION_WEBHOOK_SECRET', { infer: true }) ??
          '',
        production,
      )
    )
      throw domainError(
        401,
        'invalid_webhook_secret',
        'Unauthorized: Invalid or missing webhook secret',
      );
    return true;
  }
}
