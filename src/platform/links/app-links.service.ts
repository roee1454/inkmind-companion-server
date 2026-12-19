import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';

/**
 * Builds the links sent by mail. They are HTTPS links on the Companion host (`APP_URL`), which the
 * apps open as universal links (iOS) and app links (Android), and the web target handles otherwise.
 */
@Injectable()
export class AppLinksService {
  private readonly base: string;

  constructor(config: ConfigService<Env, true>) {
    this.base = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
  }

  invite(token: string): string {
    return `${this.base}/invite?token=${encodeURIComponent(token)}`;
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
   * page, or for the phone apps the `inkmind-auth` scheme, which the system browser sheet that opened the consent
   * page catches and closes on (an https link is not handed to an app at the end of a redirect chain).
   */
  googleSignInResult(
    to: 'web' | 'app',
    result: { code: string } | { error: string },
  ): string {
    const query =
      'code' in result
        ? `code=${encodeURIComponent(result.code)}`
        : `error=${encodeURIComponent(result.error)}`;
    return to === 'app'
      ? `inkmind-auth://google?${query}`
      : `${this.base}/auth/google?${query}`;
  }
}
