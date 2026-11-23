import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// web-push 4 is an ES module with named exports only: a default import fails under Node (not under Vitest).
import { sendNotification, setVapidDetails } from 'web-push';
import type { Env } from '../../platform/config/env.schema.js';

export interface PushPayload {
  title: string;
  body: string;
  /** An app route to open, e.g. `/conversations/abc`. */
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface WebPushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A subscription the push service no longer accepts (HTTP 404 or 410): the caller deletes it. */
export class SubscriptionGone extends Error {}

const DEFAULT_ICON = '/icons/icon-192.png';
const TTL_SECONDS = 24 * 60 * 60;

/** Standard Web Push with VAPID: browsers, and iOS home-screen web apps through Apple's push service. */
@Injectable()
export class WebPushClient {
  private readonly logger = new Logger(WebPushClient.name);
  private configured: boolean | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {}

  get publicKey(): string | null {
    return this.config.get('VAPID_PUBLIC_KEY', { infer: true }) ?? null;
  }

  /** False when the VAPID key pair is not configured; nothing is sent then. */
  isConfigured(): boolean {
    if (this.configured !== undefined) return this.configured;
    const publicKey = this.publicKey;
    const privateKey = this.config.get('VAPID_PRIVATE_KEY', { infer: true });
    if (!publicKey || !privateKey) return (this.configured = false);
    try {
      setVapidDetails(
        this.config.get('VAPID_SUBJECT', { infer: true }),
        publicKey,
        privateKey,
      );
      return (this.configured = true);
    } catch (error) {
      this.logger.error(
        `Invalid VAPID configuration: ${error instanceof Error ? error.message : String(error)}`,
      );
      return (this.configured = false);
    }
  }

  async send(target: WebPushTarget, payload: PushPayload): Promise<void> {
    const body = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/notifications',
      tag: payload.tag ?? `inkmind-${Date.now()}`,
      icon: payload.icon ?? DEFAULT_ICON,
      badge: payload.badge ?? DEFAULT_ICON,
    });
    try {
      await sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        body,
        { TTL: TTL_SECONDS, urgency: 'high' },
      );
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) throw new SubscriptionGone();
      throw error;
    }
  }
}
