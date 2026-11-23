import type { ConfigService } from '@nestjs/config';
import { beforeEach, vi } from 'vitest';
import type { Env } from '../../platform/config/env.schema.js';

const sendNotification = vi.fn();
const setVapidDetails = vi.fn();
vi.mock('web-push', () => ({
  sendNotification: (...a: unknown[]) => sendNotification(...a),
  setVapidDetails: (...a: unknown[]) => setVapidDetails(...a),
}));

const { SubscriptionGone, WebPushClient } =
  await import('./web-push.client.js');

// Ported from the old app's tests/features/notifications/web-push.server.test.ts (configureVapid, delivery).
const sender = (env: Partial<Env>) =>
  new WebPushClient({
    get: (key: keyof Env) => env[key],
  } as unknown as ConfigService<Env, true>);
const KEYS = {
  VAPID_PUBLIC_KEY: 'test-public-key',
  VAPID_PRIVATE_KEY: 'test-private-key',
  VAPID_SUBJECT: 'mailto:test@inkmind.io',
};
const target = {
  endpoint: 'https://web.push.apple.com/abc',
  p256dh: 'p',
  auth: 'a',
};

beforeEach(() => {
  sendNotification.mockReset().mockResolvedValue({});
  setVapidDetails.mockReset();
});

describe('WebPushClient', () => {
  it('configures VAPID with the subject and keys from the environment, once', () => {
    const s = sender(KEYS);
    expect(s.isConfigured()).toBe(true);
    expect(s.isConfigured()).toBe(true);
    expect(setVapidDetails).toHaveBeenCalledTimes(1);
    expect(setVapidDetails).toHaveBeenCalledWith(
      'mailto:test@inkmind.io',
      'test-public-key',
      'test-private-key',
    );
    expect(s.publicKey).toBe('test-public-key');
  });

  it('is not configured without the key pair, and exposes no public key', () => {
    expect(sender({ VAPID_SUBJECT: 'mailto:x@y.z' }).isConfigured()).toBe(
      false,
    );
    expect(sender({ VAPID_PUBLIC_KEY: 'only-public' }).isConfigured()).toBe(
      false,
    );
    expect(sender({}).publicKey).toBeNull();
    expect(setVapidDetails).not.toHaveBeenCalled();
  });

  it('is not configured when the keys are rejected', () => {
    setVapidDetails.mockImplementation(() => {
      throw new Error('Vapid public key must be a URL safe Base 64');
    });
    expect(sender(KEYS).isConfigured()).toBe(false);
  });

  it('sends the payload with a 24 hour window and high urgency, filling in the defaults', async () => {
    await sender(KEYS).send(target, {
      title: 'הודעה חדשה',
      body: 'שלום',
      url: '/conversations/c1',
    });
    const [subscription, body, options] = sendNotification.mock.calls[0]!;
    expect(subscription).toEqual({
      endpoint: target.endpoint,
      keys: { p256dh: 'p', auth: 'a' },
    });
    expect(JSON.parse(body)).toMatchObject({
      title: 'הודעה חדשה',
      body: 'שלום',
      url: '/conversations/c1',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
    });
    expect(JSON.parse(body).tag).toMatch(/^inkmind-/);
    expect(options).toEqual({ TTL: 86_400, urgency: 'high' });
  });

  it('opens the notifications screen by default', async () => {
    await sender(KEYS).send(target, { title: 't', body: 'b' });
    expect(JSON.parse(sendNotification.mock.calls[0]![1]).url).toBe(
      '/notifications',
    );
  });

  it.each([404, 410])(
    'reports a subscription the push service answers %i for as gone',
    async (statusCode) => {
      sendNotification.mockRejectedValue(
        Object.assign(new Error('gone'), { statusCode }),
      );
      await expect(
        sender(KEYS).send(target, { title: 't', body: 'b' }),
      ).rejects.toBeInstanceOf(SubscriptionGone);
    },
  );

  it('lets other failures through unchanged', async () => {
    sendNotification.mockRejectedValue(
      Object.assign(new Error('rate limited'), { statusCode: 429 }),
    );
    await expect(
      sender(KEYS).send(target, { title: 't', body: 'b' }),
    ).rejects.toThrow('rate limited');
  });
});
