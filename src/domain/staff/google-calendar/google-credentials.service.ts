import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  isAdminRole,
  type AuthUser,
} from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { SecretBox } from '../../../platform/common/crypto/secret-box.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  GOOGLE_SCOPES,
  GoogleCalendarApi,
  type GoogleTokens,
} from '../../../integrations/google-calendar/google-calendar.api.js';

export class NotConnectedError extends Error {
  constructor() {
    super('No Google Calendar connection found for this staff member.');
  }
}

/** An artist's Google connection: tokens encrypted at rest, and a fresh access token on demand. */
@Injectable()
export class GoogleCredentialsService {
  private readonly logger = new Logger(GoogleCredentialsService.name);
  private readonly box: SecretBox;
  /** One refresh per artist at a time: parallel calls wait for it instead of each asking Google (bug 28). */
  private readonly refreshing = new Map<string, Promise<string>>();

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly api: GoogleCalendarApi,
    private readonly events: EventsService,
  ) {
    this.box = new SecretBox(config.get('ENCRYPTION_KEY', { infer: true }));
  }

  /** An artist manages their own calendar; owners and admins anyone's. */
  assertCanManage(actor: AuthUser, staffId: string): void {
    if (!isAdminRole(actor.role) && actor.id !== staffId)
      throw domainError('forbidden', 'אין הרשאה לנהל יומן של עובד אחר.');
  }

  async save(staffId: string, tokens: GoogleTokens): Promise<void> {
    const data = {
      googleCalendarId: tokens.email || 'primary',
      googleAccountEmail: tokens.email,
      googleAccountPicture: tokens.picture,
      accessToken: this.box.encrypt(tokens.accessToken),
      refreshToken: this.box.encrypt(tokens.refreshToken),
      tokenExpiresAt: tokens.expiresAt,
      scope: GOOGLE_SCOPES.join(' '),
      connectedAt: new Date(),
    };
    await this.prisma.googleCredential.upsert({
      where: { staffId },
      create: { staffId, ...data },
      update: data,
    });
    this.events.emit({ type: 'staff.updated', staffId });
  }

  /** Who is connected, for the settings screen. */
  list() {
    return this.prisma.googleCredential.findMany({
      include: { staff: { select: { id: true, name: true } } },
      orderBy: { connectedAt: 'asc' },
    });
  }

  async isConnected(staffId: string): Promise<boolean> {
    return (
      (await this.prisma.googleCredential.count({ where: { staffId } })) > 0
    );
  }

  /** An access token that is good for at least a minute, refreshed when it is not. */
  async accessToken(
    staffId: string,
  ): Promise<{ accessToken: string; calendarId: string }> {
    const row = await this.prisma.googleCredential.findUnique({
      where: { staffId },
    });
    if (!row?.refreshToken) throw new NotConnectedError();
    const calendarId = row.googleCalendarId || 'primary';
    const fresh =
      row.accessToken &&
      row.tokenExpiresAt &&
      row.tokenExpiresAt.getTime() > Date.now() + 60_000;
    if (fresh)
      return {
        accessToken: this.box.decrypt(row.accessToken as string),
        calendarId,
      };

    let pending = this.refreshing.get(staffId);
    if (!pending) {
      pending = (async () => {
        const refreshed = await this.api.refresh(
          this.box.decrypt(row.refreshToken as string),
        );
        await this.prisma.googleCredential
          .update({
            where: { staffId },
            data: {
              accessToken: this.box.encrypt(refreshed.accessToken),
              tokenExpiresAt: refreshed.expiresAt,
            },
          })
          .catch(() => null);
        return refreshed.accessToken;
      })().finally(() => this.refreshing.delete(staffId));
      this.refreshing.set(staffId, pending);
    }
    try {
      return { accessToken: await pending, calendarId };
    } catch (error) {
      throw new Error(
        `Failed to refresh Google access token: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Revokes the grant at Google (best effort) and forgets the tokens. */
  async disconnect(staffId: string): Promise<void> {
    const row = await this.prisma.googleCredential.findUnique({
      where: { staffId },
    });
    if (!row) return;
    if (row.refreshToken) {
      try {
        await this.api.revoke(this.box.decrypt(row.refreshToken));
      } catch (error) {
        this.logger.error(
          `revoking the Google token of ${staffId} failed: ${String(error)}`,
        );
      }
    }
    await this.prisma.googleCredential.delete({ where: { staffId } });
    this.events.emit({ type: 'staff.updated', staffId });
  }
}
