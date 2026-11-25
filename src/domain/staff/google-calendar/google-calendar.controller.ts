import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { type AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { GoogleCalendarApi } from '../../../integrations/google-calendar/google-calendar.api.js';
import { signOAuthState } from '../../../integrations/google-calendar/google-oauth-state.js';
import { GoogleCredentialsService } from './google-credentials.service.js';
import {
  ConnectResultDto,
  GoogleConnectionDto,
} from './google-calendar.dto.js';

@ApiTags('google-calendar')
@ApiBearerAuth()
@ApiProblems(401)
@Controller()
export class StaffGoogleCalendarController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly api: GoogleCalendarApi,
    private readonly credentials: GoogleCredentialsService,
  ) {}

  @Get('google-calendar/connections')
  @ApiOperation({
    operationId: 'GoogleCalendarController_connections',
    summary: 'Who has connected a Google calendar',
  })
  @ZodResponse({ status: 200, type: [GoogleConnectionDto] })
  async connections(): Promise<GoogleConnectionDto[]> {
    return (await this.credentials.list()).map((c) => ({
      staffId: c.staffId,
      staffName: c.staff.name,
      email: c.googleAccountEmail || c.googleCalendarId,
      picture: c.googleAccountPicture,
      connectedAt: c.connectedAt.toISOString(),
    }));
  }

  @Post('staff/:staffId/google-calendar/connect')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'GoogleCalendarController_connect',
    summary: 'Start connecting a Google calendar',
    description:
      'Returns the Google consent URL for the app to open in the browser. 503 while Google is not configured on the server.',
  })
  @ApiProblems(403, 503)
  @ZodResponse({ status: 200, type: ConnectResultDto })
  connect(
    @CurrentUser() actor: AuthUser,
    @Param('staffId') staffId: string,
  ): ConnectResultDto {
    this.credentials.assertCanManage(actor, staffId);
    if (!this.api.isConfigured())
      throw domainError(
        503,
        'google_not_configured',
        'חיבור יומן גוגל עדיין לא הוגדר בשרת.',
      );
    return {
      authUrl: this.api.authUrl(
        signOAuthState(staffId, this.config.get('JWT_SECRET', { infer: true })),
      ),
    };
  }
}
