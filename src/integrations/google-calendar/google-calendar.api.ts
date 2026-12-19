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

/** Sign-in asks for the person's identity and the calendar in one consent screen. */
export const GOOGLE_SIGN_IN_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/calendar.events',
];

/** What a sign-in brings back: the verified identity and, when the calendar box was left ticked, its tokens. */
export interface GoogleSignInResult {
  sub: string;
  email: string;
  emailVerified: boolean;
  nonce: string | null;
  picture: string | null;
  /** Null when the person unticked the calendar, or Google sent no refresh token (it does only on a first consent). */
  calendar: GoogleTokens | null;
  /** The calendar scope was granted, with or without a refresh token. */
  calendarGranted: boolean;
}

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

  /** True when the sign-in callback is configured as well as the client. */
  isSignInConfigured(): boolean {
    return Boolean(
      this.config.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }) &&
      this.config.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true }) &&
      this.config.get('GOOGLE_AUTH_REDIRECT_URI', { infer: true }),
    );
  }

  private signInClient(): OAuth2Client {
    return new OAuth2Client(
      this.config.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }),
      this.config.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true }),
      this.config.get('GOOGLE_AUTH_REDIRECT_URI', { infer: true }),
    );
  }

  /** `select_account` lets a person with several Google accounts pick; consent is shown only when Google needs it. */
  /**
   * The consent page of a sign-in. `consent` asks Google again for the same account (`loginHint`) with its consent
   * screen, the only way to get a refresh token for a calendar this app was granted before.
   */
  signInUrl(
    state: string,
    nonce: string,
    again?: { consent: true; loginHint: string },
  ): string {
    return this.signInClient().generateAuthUrl({
      access_type: 'offline',
      include_granted_scopes: true,
      prompt: again ? 'consent' : 'select_account',
      ...(again ? { login_hint: again.loginHint } : {}),
      scope: GOOGLE_SIGN_IN_SCOPES,
      state,
      nonce,
    });
  }

  /** Trades the callback's code and verifies the ID token (signature, audience, issuer, expiry) with Google's keys. */
  async exchangeSignInCode(code: string): Promise<GoogleSignInResult> {
    const client = this.signInClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new Error('Google returned no ID token');
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }),
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email)
      throw new Error('Google ID token has no subject or email');
    const calendarGranted = (tokens.scope ?? '')
      .split(' ')
      .includes(GOOGLE_SCOPES[0]!);
    const calendar =
      calendarGranted &&
      tokens.access_token &&
      tokens.refresh_token
        ? {
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token,
            expiresAt: new Date(tokens.expiry_date ?? Date.now() + 3_600_000),
            email: payload.email,
            picture: payload.picture ?? null,
          }
        : null;
    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      nonce: payload.nonce ?? null,
      picture: payload.picture ?? null,
      calendar,
      calendarGranted,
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
