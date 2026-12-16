import { calendar, type calendar_v3 } from '@googleapis/calendar';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import type { Env } from '../../platform/config/env.schema.js';
import { STUDIO_TIMEZONE } from '../../platform/common/time/timezone.js';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  email: string;
  picture: string | null;
}

export interface CalendarEventInput {
  title: string;
  startsAt: string;
  endsAt: string;
  description?: string;
}

export type GoogleEvent = calendar_v3.Schema$Event;

/**
 * Every call to Google, and nothing else. A class of its own so the tests replace it and never touch
 * the network; the rest of the integration (tokens, sync, busy time) is plain code over it.
 */
@Injectable()
export class GoogleCalendarApi {
  constructor(private readonly config: ConfigService<Env, true>) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }) &&
      this.config.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true }) &&
      this.config.get('GOOGLE_OAUTH_REDIRECT_URI', { infer: true }),
    );
  }

  private oauth(): OAuth2Client {
    return new OAuth2Client(
      this.config.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }),
      this.config.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true }),
      this.config.get('GOOGLE_OAUTH_REDIRECT_URI', { infer: true }),
    );
  }

  private cal(accessToken: string) {
    const auth = this.oauth();
    auth.setCredentials({ access_token: accessToken });
    return calendar({ version: 'v3', auth });
  }

  authUrl(state: string): string {
    return this.oauth().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: GOOGLE_SCOPES,
      state,
    });
  }

  async exchangeCode(code: string): Promise<GoogleTokens> {
    const client = this.oauth();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token || !tokens.access_token)
      throw new Error(
        'Google did not return a refresh token. Please re-consent.',
      );
    client.setCredentials(tokens);
    const { data } = await client.request<{ email?: string; picture?: string }>(
      {
        url: 'https://www.googleapis.com/oauth2/v2/userinfo',
      },
    );
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: new Date(tokens.expiry_date ?? Date.now() + 3_600_000),
      email: data.email ?? '',
      picture: data.picture ?? null,
    };
  }

  async refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; expiresAt: Date }> {
    const client = this.oauth();
    client.setCredentials({ refresh_token: refreshToken });
    const { credentials } = await client.refreshAccessToken();
    if (!credentials.access_token)
      throw new Error('Google returned no access token');
    return {
      accessToken: credentials.access_token,
      expiresAt: new Date(credentials.expiry_date ?? Date.now() + 3_600_000),
    };
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.oauth().revokeToken(refreshToken);
  }

  async insertEvent(
    accessToken: string,
    calendarId: string,
    input: CalendarEventInput,
  ): Promise<string> {
    const res = await this.cal(accessToken).events.insert({
      calendarId,
      requestBody: body(input),
    });
    if (!res.data.id) throw new Error('Google did not return an event ID.');
    return res.data.id;
  }

  async patchEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
    input: CalendarEventInput,
  ): Promise<void> {
    await this.cal(accessToken).events.patch({
      calendarId,
      eventId,
      requestBody: body(input),
    });
  }

  /** Google's 404 and 410 (already gone) count as success, which is what makes re-runs safe. */
  async deleteEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
  ): Promise<void> {
    await this.cal(accessToken)
      .events.delete({ calendarId, eventId })
      .catch((err: unknown) => {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? err.code
            : undefined;
        if (code !== 404 && code !== 410) throw err;
      });
  }

  async listEvents(
    accessToken: string,
    calendarId: string,
    timeMin: string,
    timeMax: string,
  ): Promise<GoogleEvent[]> {
    const res = await this.cal(accessToken).events.list({
      calendarId,
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: 'startTime',
      timeZone: STUDIO_TIMEZONE,
    });
    return res.data.items ?? [];
  }
}

/** Marks an event as the studio's own copy of an appointment, so availability never reads it as the artist's personal time. */
export const STUDIO_EVENT_MARK = 'inkmindStudioEvent';

const body = (input: CalendarEventInput) => ({
  summary: input.title,
  description: input.description,
  extendedProperties: { private: { [STUDIO_EVENT_MARK]: '1' } },
  start: { dateTime: input.startsAt },
  end: { dateTime: input.endsAt },
});
