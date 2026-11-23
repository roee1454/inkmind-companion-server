import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { WhatsAppApiError } from '../../integrations/whatsapp/whatsapp.client.js';
import { WhatsAppConfig } from './whatsapp-config.service.js';
import {
  TestConnectionDto,
  WhatsAppErrorLogDto,
  WhatsAppSettingsDto,
} from './whatsapp.dto.js';
import { WhatsAppErrorLog } from './whatsapp-error-log.service.js';
import { WhatsAppGateway } from './whatsapp.gateway.service.js';

/**
 * Read-only diagnostics: what is configured, a live connection test and the recent errors. The
 * credentials themselves are set in the environment, so there is no write path here on purpose.
 */
@ApiTags('whatsapp')
@ApiBearerAuth()
@ApiProblems(401, 403)
@AdminOnly()
@Controller('whatsapp')
export class WhatsAppDiagnosticsController {
  constructor(
    private readonly config: WhatsAppConfig,
    private readonly gateway: WhatsAppGateway,
    private readonly errors: WhatsAppErrorLog,
  ) {}

  @Get('settings')
  @ZodResponse({ status: 200, type: WhatsAppSettingsDto })
  settings(): WhatsAppSettingsDto {
    const s = this.config.settings();
    return {
      phoneNumberId: s?.phoneNumberId ?? '',
      businessAccountId: s?.businessAccountId ?? '',
      verifyToken: s?.verifyToken ?? '',
      hasAccessToken: Boolean(s?.accessToken),
      hasAppSecret: Boolean(s?.appSecret),
      hasPhoneNumberId: Boolean(s?.phoneNumberId),
      hasBusinessAccountId: Boolean(s?.businessAccountId),
      hasVerifyToken: Boolean(s?.verifyToken),
    };
  }

  @Post('test-connection')
  @HttpCode(200)
  @ApiProblems(409, 502)
  @ZodResponse({ status: 200, type: TestConnectionDto })
  async testConnection(): Promise<TestConnectionDto> {
    if (!this.gateway.isConfigured()) {
      const message =
        'חסרים משתני הסביבה WHATSAPP_PHONE_NUMBER_ID או WHATSAPP_ACCESS_TOKEN.';
      await this.errors.log('test_connection', message);
      throw domainError(409, 'whatsapp_not_configured', message);
    }
    try {
      return await this.gateway.client().getPhoneNumberInfo();
    } catch (error) {
      const message =
        error instanceof WhatsAppApiError
          ? `בדיקת החיבור נכשלה (${error.httpStatus}): ${error.message}`
          : 'בדיקת החיבור נכשלה.';
      await this.errors.log('test_connection', message);
      throw domainError(502, 'whatsapp_connection_failed', message);
    }
  }

  @Get('error-log')
  @ZodResponse({ status: 200, type: WhatsAppErrorLogDto })
  async errorLog(): Promise<WhatsAppErrorLogDto> {
    return (await this.errors.recent()).map((row) => ({
      id: row.id,
      source: row.source,
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
