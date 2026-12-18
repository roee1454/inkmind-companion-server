import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
  BadRequestException,
  Header,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Logger } from '@nestjs/common';
import { Public } from '../../platform/common/auth/public.decorator.js';
import { parseWebhookPayload } from '../../integrations/whatsapp/webhook-parser.js';
import { WhatsAppConfig } from '../../domain/whatsapp/whatsapp-config.service.js';
import { WhatsAppErrorLog } from '../../domain/whatsapp/whatsapp-error-log.service.js';
import { InboundMessageService } from './inbound-message.service.js';
import { WebhookSignatureGuard } from './webhook-signature.guard.js';

/**
 * Meta's WhatsApp Cloud API webhook: a stable public URL called by an external system, so it is not
 * part of the app's OpenAPI contract. The signature check runs first and short-circuits everything:
 * without it anyone who found the URL could forge inbound messages.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  private readonly logger = new Logger(WhatsAppWebhookController.name);

  constructor(
    private readonly config: WhatsAppConfig,
    private readonly errors: WhatsAppErrorLog,
    private readonly inbound: InboundMessageService,
  ) {}

  /** The verification handshake Meta runs once when the webhook URL is saved: echo `hub.challenge` iff the token matches. */
  @Get()
  @Header('Content-Type', 'text/plain')
  verify(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') token?: string,
    @Query('hub.challenge') challenge?: string,
  ): string {
    const expected = this.config.settings()?.verifyToken;
    if (mode === 'subscribe' && token && token === expected) {
      return challenge ?? '';
    }
    throw new ForbiddenException('Forbidden');
  }

  /**
   * Inbound messages and status updates. Meta expects a fast 200, so any processing error is logged and
   * swallowed after the signature passed: otherwise Meta retries and may disable the webhook.
   */
  @Post()
  @HttpCode(200)
  @UseGuards(WebhookSignatureGuard)
  @Header('Content-Type', 'text/plain')
  async receive(
    @Req() request: Request & { rawBody?: Buffer },
  ): Promise<string> {
    const raw = request.rawBody ?? Buffer.from('');
    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('Bad Request');
    }

    const ownNumber = this.config.settings()?.phoneNumberId;
    for (const event of parseWebhookPayload(payload)) {
      // An app can serve several numbers (a test number, another studio): only this studio's number is ours (BC-078).
      if (ownNumber && event.phoneNumberId && event.phoneNumberId !== ownNumber) {
        this.logger.warn(`skipped ${event.kind} ${event.wamid} for another phone number ${event.phoneNumberId}`);
        continue;
      }
      try {
        await this.inbound.process(event);
      } catch (error) {
        this.logger.error(`failed to process event ${event.wamid}`, error);
        const message = error instanceof Error ? error.message : String(error);
        await this.errors.log(
          'webhook_processing',
          `wamid ${event.wamid}: ${message}`,
        );
      }
    }
    return 'OK';
  }
}
