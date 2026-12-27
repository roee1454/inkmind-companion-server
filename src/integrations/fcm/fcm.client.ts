import { createSign } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';
import type { PushPayload } from '../web-push/web-push.client.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

/** Firebase no longer knows this registration token (the app was uninstalled or the token rotated). */
export class FcmTokenGone extends Error {
  constructor() {
    super('The FCM registration token is no longer valid');
  }
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString('base64url');

/**
 * Firebase Cloud Messaging over the HTTP v1 API, for the Android and iOS apps (Firebase hands iOS to APNs).
 * Authenticates with a service account: a signed JWT is traded for an access token, cached until shortly
 * before it expires. No SDK: the whole exchange is two `fetch` calls.
 */
@Injectable()
export class FcmClient {
  private readonly logger = new Logger(FcmClient.name);
  private account: ServiceAccount | null | undefined;
  private cached: { token: string; expiresAt: number } | undefined;
  private refreshing: Promise<string> | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  private get projectId(): string | undefined {
    return this.config.get('FCM_PROJECT_ID', { infer: true });
  }

  /** False without a project id and a readable service account; nothing is sent then. */
  isConfigured(): boolean {
    return Boolean(this.projectId && this.serviceAccount());
  }

  private serviceAccount(): ServiceAccount | null {
    if (this.account !== undefined) return this.account;
    const json = this.config.get('FCM_SERVICE_ACCOUNT_JSON', { infer: true });
    if (!json) return (this.account = null);
    try {
      const parsed = JSON.parse(json) as Partial<ServiceAccount>;
      if (parsed.client_email && parsed.private_key)
        return (this.account = {
          client_email: parsed.client_email,
          private_key: parsed.private_key,
        });
    } catch {
      // Fall through: reported once below.
    }
    this.logger.warn(
      'FCM_SERVICE_ACCOUNT_JSON is not a service account key; FCM is disabled',
    );
    return (this.account = null);
  }

  private accessToken(): Promise<string> {
    const now = Date.now();
    if (this.cached && this.cached.expiresAt - 60_000 > now)
      return Promise.resolve(this.cached.token);
    // One exchange at a time, so a burst of pushes does not sign and post a JWT each.
    this.refreshing ??= this.exchange().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private async exchange(): Promise<string> {
    const account = this.serviceAccount()!;
    const issuedAt = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
      JSON.stringify({
        iss: account.client_email,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: issuedAt,
        exp: issuedAt + 3600,
      }),
    )}`;
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(account.private_key);
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${base64url(signature)}`,
      }),
    });
    if (!response.ok)
      throw new Error(`Google token exchange answered ${response.status}`);
    const body = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    this.cached = {
      token: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
    return body.access_token;
  }

  async send(token: string, payload: PushPayload): Promise<void> {
    const data: Record<string, string> = {};
    if (payload.url) data.url = payload.url;
    if (payload.tag) data.tag = payload.tag;
    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${this.projectId}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.accessToken()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: payload.title, body: payload.body },
            data,
            android: {
              priority: 'HIGH',
              ...(payload.tag ? { notification: { tag: payload.tag } } : {}),
            },
            apns: {
              headers: { 'apns-priority': '10' },
              // APNs plays a sound only when the payload names one.
              payload: { aps: { sound: 'default' } },
            },
          },
        }),
      },
    );
    if (response.ok) return;
    const detail = await response.text();
    if (
      response.status === 404 ||
      (response.status === 400 && /registration token/i.test(detail))
    )
      throw new FcmTokenGone();
    if (response.status === 401) this.cached = undefined;
    throw new Error(`FCM answered ${response.status}: ${detail.slice(0, 200)}`);
  }
}
