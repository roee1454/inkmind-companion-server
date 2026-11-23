import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  BadRequestException,
  InternalServerErrorException,
  Header,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Logger } from '@nestjs/common';
import { Public } from '../../common/auth/public.decorator.js';
import { parseWebhookPayload } from '../../integrations/whatsapp/webhook-parser.js';
import { WhatsAppConfig } from '../whatsapp/whatsapp-config.service.js';
import { WhatsAppErrorLog } from '../whatsapp/whatsapp-error-log.service.js';
import { InboundMessageService } from './inbound-message.service.js';
import { isValidSignature } from './webhook-signature.js';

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
   * Inbound messages and status updates. A 200 means every event is stored: when processing fails the
   * error is logged and answered with a 500, so Meta delivers the event again (a message already stored is
   * not stored twice).
   */
  @Post()
  @HttpCode(200)
  @Header('Content-Type', 'text/plain')
  async receive(
    @Req() request: Request & { rawBody?: Buffer },
  ): Promise<string> {
    const raw = request.rawBody ?? Buffer.from('');
    const signature = request.headers['x-hub-signature-256'];
    const appSecret = this.config.settings()?.appSecret ?? '';
    if (
      !isValidSignature(
        raw,
        Array.isArray(signature) ? signature[0] : signature,
        appSecret,
      )
    ) {
      await this.errors.log(
        'webhook_signature',
        'Rejected inbound webhook: invalid or missing X-Hub-Signature-256.',
      );
      throw new ForbiddenException('Forbidden');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new BadRequestException('Bad Request');
    }

    for (const event of parseWebhookPayload(payload)) {
      try {
        await this.inbound.process(event);
      } catch (error) {
        this.logger.error(`failed to process event ${event.wamid}`, error);
        const message = error instanceof Error ? error.message : String(error);
        await this.errors.log(
          'webhook_processing',
          `wamid ${event.wamid}: ${message}`,
        );
        throw new InternalServerErrorException('Processing failed');
      }
    }
    return 'OK';
  }
}
