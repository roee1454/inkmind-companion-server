import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Redirect,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { Public } from '../../platform/common/auth/public.decorator.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import type { Env } from '../../platform/config/env.schema.js';
import { AppLinksService } from '../../platform/links/app-links.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  ConnectResultDto,
  GoogleConnectionDto,
  GoogleSyncResultDto,
} from './google-calendar.dto.js';
import { GoogleCalendarApi } from '../../integrations/google-calendar/google-calendar.api.js';
import { GoogleCredentialsService } from './google-credentials.service.js';
import {
  signOAuthState,
  verifyOAuthState,
} from '../../integrations/google-calendar/google-oauth-state.js';
import { GoogleSyncService } from './google-sync.service.js';

@ApiTags('google-calendar')
@ApiBearerAuth()
@ApiProblems(401)
@Controller()
export class GoogleCalendarController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly api: GoogleCalendarApi,
    private readonly credentials: GoogleCredentialsService,
    private readonly sync: GoogleSyncService,
    private readonly links: AppLinksService,
    private readonly prisma: PrismaService,
  ) {}

  private secret(): string {
    return this.config.get('JWT_SECRET', { infer: true });
  }

  /** An artist manages their own calendar; owners and admins anyone's. */
  private assertCanManage(actor: AuthUser, staffId: string): void {
    if (!isAdminRole(actor.role) && actor.id !== staffId)
      throw domainError(403, 'forbidden', 'אין הרשאה לנהל יומן של עובד אחר.');
  }

  @Get('google-calendar/connections')
  @ApiOperation({ summary: 'Who has connected a Google calendar' })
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
    this.assertCanManage(actor, staffId);
    if (!this.api.isConfigured())
      throw domainError(
        503,
        'google_not_configured',
        'חיבור יומן גוגל עדיין לא הוגדר בשרת.',
      );
    return {
      authUrl: this.api.authUrl(signOAuthState(staffId, this.secret())),
    };
  }

  /** Google sends the browser here after consent; the person is then sent on to the app with the outcome. */
  @Public()
  @Get('google-calendar/oauth/callback')
  @Redirect()
  @ApiOperation({
    summary:
      'Google OAuth callback (registered in Google Cloud Console; not for the app to call)',
  })
  async callback(
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ): Promise<{ url: string; statusCode: number }> {
    const to = (
      result: Parameters<AppLinksService['googleCalendarResult']>[0],
    ) => ({
      url: this.links.googleCalendarResult(result),
      statusCode: 302,
    });
    if (error || !code || !state)
      return to({ ok: false, error: error || 'missing_code' });
    const verified = verifyOAuthState(state, this.secret());
    if (!verified) return to({ ok: false, error: 'invalid_state' });
    try {
      await this.credentials.save(
        verified.staffId,
        await this.api.exchangeCode(code),
      );
      await this.sync.syncAllForStaff(verified.staffId);
      return to({ ok: true });
    } catch (e) {
      return to({
        ok: false,
        error: e instanceof Error ? e.message : 'exchange_failed',
      });
    }
  }

  @Delete('staff/:staffId/google-calendar')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({
    summary:
      'Disconnect: the events the studio made leave the calendar and the grant is revoked',
  })
  @ApiProblems(403)
  async disconnect(
    @CurrentUser() actor: AuthUser,
    @Param('staffId') staffId: string,
  ): Promise<void> {
    this.assertCanManage(actor, staffId);
    await this.sync.cleanupStaff(staffId);
    await this.credentials.disconnect(staffId);
  }

  @Post('appointments/:id/google-sync')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Try again to push an appointment to the artist’s Google calendar',
  })
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: GoogleSyncResultDto })
  async retry(@Param('id') id: string): Promise<GoogleSyncResultDto> {
    if (!(await this.prisma.appointment.count({ where: { id } })))
      throw domainError(404, 'appointment_not_found', 'התור לא נמצא.');
    await this.sync.push(id);
    const row = await this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      select: { googleSyncStatus: true },
    });
    return {
      ok: row.googleSyncStatus === 'synced',
      syncStatus: row.googleSyncStatus,
    };
  }
}
