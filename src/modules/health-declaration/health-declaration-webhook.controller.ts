import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../platform/common/auth/public.decorator.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import type { Env } from '../../platform/config/env.schema.js';
import {
  HealthDeclarationWebhookService,
  type HealthDeclarationResult,
} from './health-declaration-webhook.service.js';
import {
  healthDeclarationInputSchema,
  isValidHealthWebhookSecret,
} from './health-submission.js';

/** The Google Form's webhook. Not a staff endpoint: it is secured by a shared secret instead of a session. */
@ApiTags('webhooks')
@Public()
@Controller('webhooks/health-declaration')
export class HealthDeclarationWebhookController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly service: HealthDeclarationWebhookService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Liveness ping for the form script' })
  ping() {
    return { status: 'ok', service: 'health-declaration-webhook' };
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'A submitted health declaration',
    description:
      'Header `x-webhook-secret`, `x-health-webhook-secret` or `Authorization: Bearer`. Any shape of form answers is accepted; the name and phone fields are found by their labels.',
  })
  @ApiProblems(400, 401)
  async submit(
    @Body() body: unknown,
    @Headers('x-webhook-secret') secretA?: string,
    @Headers('x-health-webhook-secret') secretB?: string,
    @Headers('authorization') authorization?: string,
  ): Promise<{ ok: true } & HealthDeclarationResult> {
    const secret =
      secretA || secretB || authorization?.replace(/^Bearer\s+/i, '') || null;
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
    const parsed = healthDeclarationInputSchema.safeParse(body);
    if (!parsed.success)
      throw domainError(
        400,
        'validation_failed',
        `Validation failed: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      );
    return { ok: true, ...(await this.service.process(parsed.data)) };
  }
}
