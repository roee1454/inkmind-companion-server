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

  passwordReset(token: string): string {
    return `${this.base}/reset-password?token=${encodeURIComponent(token)}`;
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
}
