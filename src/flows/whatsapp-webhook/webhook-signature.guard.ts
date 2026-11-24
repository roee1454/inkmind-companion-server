import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { WhatsAppConfig } from '../../domain/whatsapp/whatsapp-config.service.js';
import { WhatsAppErrorLog } from '../../domain/whatsapp/whatsapp-error-log.service.js';

/**
 * Verifies Meta's `X-Hub-Signature-256` header against the WhatsApp app secret. Without this check,
 * anyone who discovers the webhook URL could forge inbound WhatsApp messages.
 */
export function isValidSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const [scheme, hex] = signatureHeader.split('=');
  if (scheme !== 'sha256' || !hex) return false;

  const expected = createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  const actualBuf = Buffer.from(hex, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

/** Rejects any request to the webhook that Meta did not sign: the signature check runs first and short-circuits everything. */
@Injectable()
export class WebhookSignatureGuard implements CanActivate {
  constructor(
    private readonly config: WhatsAppConfig,
    private readonly errors: WhatsAppErrorLog,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { rawBody?: Buffer }>();
    const signature = request.headers['x-hub-signature-256'];
    const appSecret = this.config.settings()?.appSecret ?? '';
    if (
      isValidSignature(
        request.rawBody ?? Buffer.from(''),
        Array.isArray(signature) ? signature[0] : signature,
        appSecret,
      )
    )
      return true;
    await this.errors.log(
      'webhook_signature',
      'Rejected inbound webhook: invalid or missing X-Hub-Signature-256.',
    );
    throw new ForbiddenException('Forbidden');
  }
}
