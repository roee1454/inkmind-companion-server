import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../platform/common/auth/public.decorator.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  HealthDeclarationWebhookService,
  type HealthDeclarationResult,
} from './health-declaration-webhook.service.js';
import { healthDeclarationInputSchema } from './health-submission.rules.js';
import { HealthWebhookSecretGuard } from './health-webhook-secret.guard.js';

/** The Google Form's webhook; the guard checks the shared secret. */
@ApiTags('webhooks')
@Public()
@Controller('webhooks/health-declaration')
export class HealthDeclarationWebhookController {
  constructor(private readonly service: HealthDeclarationWebhookService) {}

  @Get()
  @ApiOperation({ summary: 'Liveness ping for the form script' })
  ping() {
    return { status: 'ok', service: 'health-declaration-webhook' };
  }

  @Post()
  @HttpCode(200)
  @UseGuards(HealthWebhookSecretGuard)
  @ApiOperation({
    summary: 'A submitted health declaration',
    description:
      'Header `x-webhook-secret`, `x-health-webhook-secret` or `Authorization: Bearer`. Any shape of form answers is accepted; the name and phone fields are found by their labels.',
  })
  @ApiProblems(400, 401)
  async submit(
    @Body() body: unknown,
    // The guard reads the secret; these stay in the signature only so the contract lists them as before.
    @Headers('x-webhook-secret') _secretA?: string,
    @Headers('x-health-webhook-secret') _secretB?: string,
    @Headers('authorization') _authorization?: string,
  ): Promise<{ ok: true } & HealthDeclarationResult> {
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
