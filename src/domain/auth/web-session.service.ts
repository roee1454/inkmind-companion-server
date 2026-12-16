import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { Env } from '../../platform/config/env.schema.js';
import type { SessionDto } from './auth.dto.js';
import { REFRESH_TOKEN_TTL_MS } from './token.service.js';
import {
  REFRESH_COOKIE,
  isWebClient,
  refreshCookieOptions,
} from './web-session.rules.js';

/** Hands a session to its client: a web client (`X-Client: web`) gets the refresh token as a cookie, the others in the body. */
@Injectable()
export class WebSessionDelivery {
  private readonly webMode: boolean;
  readonly cookie: ReturnType<typeof refreshCookieOptions>;

  constructor(config: ConfigService<Env, true>) {
    const webOrigin = config.get('WEB_ORIGIN', { infer: true });
    this.webMode = webOrigin !== undefined;
    this.cookie = refreshCookieOptions(webOrigin);
  }

  isWeb(client: string | undefined): boolean {
    return this.webMode && isWebClient(client);
  }

  deliver(session: SessionDto, web: boolean, res: Response): SessionDto {
    if (!web) return session;
    const { refreshToken, ...rest } = session;
    if (refreshToken)
      res.cookie(REFRESH_COOKIE, refreshToken, {
        ...this.cookie,
        maxAge: REFRESH_TOKEN_TTL_MS,
      });
    return rest;
  }
}
