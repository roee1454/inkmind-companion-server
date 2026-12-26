import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';

/**
 * Builds the links sent by mail and written to Google Calendar events. They are HTTPS links on the Companion host (`APP_URL`), which the
 * apps open as universal links (iOS) and app links (Android), and the web target handles otherwise.
 */
@Injectable()
export class AppLinksService {
  private readonly base: string;
  private readonly apiBase: string;

  constructor(config: ConfigService<Env, true>) {
    this.base = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
    this.apiBase = (
      config.get('PUBLIC_API_URL', { infer: true }) ?? ''
    ).replace(/\/+$/, '');
  }

  invite(token: string): string {
    return `${this.base}/invite?token=${encodeURIComponent(token)}`;
  }

  /** The project's page: the details, the appointments, the payments and the customer in one place. */
  project(projectId: string): string {
    return `${this.base}/projects/${encodeURIComponent(projectId)}`;
  }

  /** Where the browser lands after the Google consent screen: the app's calendar settings, with the outcome. */
  googleCalendarResult(
    result: { ok: true } | { ok: false; error: string },
  ): string {
    const query = result.ok
      ? 'status=connected'
      : `status=error&error=${encodeURIComponent(result.error)}`;
    return `${this.base}/settings/google-calendar?${query}`;
  }

  /**
   * Where a Google sign-in lands, with the one-time code or the reason it was refused: the web app's `/auth/google`
   * page, or `/v1/oauth/authorize/return` on the API for an AI app asking for access, or for the phone apps the `inkmind-auth` scheme, which the system browser sheet that opened the consent
   * page catches and closes on (an https link is not handed to an app at the end of a redirect chain).
   */
  googleSignInResult(
    to: 'web' | 'app' | 'oauth',
    result: { code: string } | { error: string },
  ): string {
    const query =
      'code' in result
        ? `code=${encodeURIComponent(result.code)}`
        : `error=${encodeURIComponent(result.error)}`;
    if (to === 'app') return `inkmind-auth://google?${query}`;
    // An AI app asking for access: the API's own sign-in page, which holds the request in the browser.
    if (to === 'oauth')
      return `${this.apiBase}/v1/oauth/authorize/return?${query}`;
    return `${this.base}/auth/google?${query}`;
  }
}
