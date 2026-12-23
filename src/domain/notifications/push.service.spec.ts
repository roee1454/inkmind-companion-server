import { vi } from 'vitest';
import type { PrismaService } from '../../platform/prisma/prisma.service.js';
import { PushService } from './push.service.js';
import {
  FcmTokenGone,
  type FcmClient,
} from '../../integrations/fcm/fcm.client.js';
import {
  SubscriptionGone,
  type WebPushClient,
} from '../../integrations/web-push/web-push.client.js';

const device = (fields: Record<string, unknown>) => ({
  id: 'd1',
  platform: 'web_push',
  token: 'https://push.test/1',
  p256dh: 'p',
  authKey: 'a',
  ...fields,
});

function setup(
  devices: unknown[],
  sender: Partial<{
    isConfigured: () => boolean;
    send: (...a: unknown[]) => Promise<void>;
  }> = {},
  fcmSender: Partial<{
    isConfigured: () => boolean;
    send: (...a: unknown[]) => Promise<void>;
  }> = {},
) {
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const findMany = vi.fn().mockResolvedValue(devices);
  const prisma = {
    deviceToken: { findMany, deleteMany },
  } as unknown as PrismaService;
  const webPush = {
    isConfigured: () => true,
    send: vi.fn().mockResolvedValue(undefined),
    ...sender,
  } as unknown as WebPushClient;
  const fcm = {
    isConfigured: () => false,
    send: vi.fn().mockResolvedValue(undefined),
    ...fcmSender,
  } as unknown as FcmClient;
  return {
    service: new PushService(prisma, webPush, fcm),
    findMany,
    deleteMany,
    webPush,
    fcm,
  };
}

describe('PushService.broadcast', () => {
  it('sends to every web push device and counts them', async () => {
    const { service, webPush } = setup([
      device({ id: 'a' }),
      device({ id: 'b', token: 'https://push.test/2' }),
    ]);
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 2,
      failed: 0,
      skipped: 0,
    });
    expect(webPush.send).toHaveBeenCalledTimes(2);
  });

  it('limits the audience to one staff member when asked', async () => {
    const { service, findMany } = setup([]);
    await service.broadcast({ title: 't', body: 'b' }, 'staff-1');
    expect(findMany).toHaveBeenCalledWith({ where: { staff: { active: true }, staffId: 'staff-1' } });
    await service.broadcast({ title: 't', body: 'b' });
    expect(findMany).toHaveBeenLastCalledWith({ where: { staff: { active: true } } });
  });

  it('skips platforms that have no sender yet, and devices without keys, instead of failing', async () => {
    const { service, webPush } = setup([
      device({ platform: 'apns', p256dh: null, authKey: null }),
      device({ platform: 'fcm' }),
      device({ id: 'nokeys', p256dh: null }),
    ]);
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 0,
      failed: 0,
      skipped: 3,
    });
    expect(webPush.send).not.toHaveBeenCalled();
  });

  it('sends nothing and skips every device when web push is not configured', async () => {
    const { service, webPush } = setup([device({})], {
      isConfigured: () => false,
    });
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 0,
      failed: 0,
      skipped: 1,
    });
    expect(webPush.send).not.toHaveBeenCalled();
  });

  it('removes a subscription the push service says is gone, and keeps one that failed for another reason', async () => {
    const send = vi
      .fn()
      .mockImplementation(async (target: { endpoint: string }) => {
        if (target.endpoint === 'https://push.test/gone')
          throw new SubscriptionGone();
        if (target.endpoint === 'https://push.test/flaky')
          throw new Error('timeout');
      });
    const { service, deleteMany } = setup(
      [
        device({ id: 'gone', token: 'https://push.test/gone' }),
        device({ id: 'flaky', token: 'https://push.test/flaky' }),
        device({ id: 'ok', token: 'https://push.test/ok' }),
      ],
      { send },
    );
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 1,
      failed: 2,
      skipped: 0,
    });
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'gone' } });
  });

  it('sends to FCM devices when Firebase is configured', async () => {
    const { service, fcm, webPush } = setup(
      [device({ id: 'f', platform: 'fcm', token: 'fcm-token' })],
      {},
      { isConfigured: () => true },
    );
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 1,
      failed: 0,
      skipped: 0,
    });
    expect(fcm.send).toHaveBeenCalledWith('fcm-token', {
      title: 't',
      body: 'b',
    });
    expect(webPush.send).not.toHaveBeenCalled();
  });

  it('skips FCM devices while Firebase is not configured, and apns devices always', async () => {
    const { service, fcm } = setup([
      device({ id: 'f', platform: 'fcm', token: 'fcm-token' }),
      device({ id: 'i', platform: 'apns', token: 'apns-token' }),
    ]);
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 0,
      failed: 0,
      skipped: 2,
    });
    expect(fcm.send).not.toHaveBeenCalled();
  });

  it('deletes an FCM token Firebase no longer knows and keeps the others', async () => {
    const { service, deleteMany } = setup(
      [
        device({ id: 'gone', platform: 'fcm', token: 'old' }),
        device({ id: 'ok', platform: 'fcm', token: 'new' }),
      ],
      {},
      {
        isConfigured: () => true,
        send: vi.fn(async (token: unknown) => {
          if (token === 'old') throw new FcmTokenGone();
        }),
      },
    );
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 1,
      failed: 1,
      skipped: 0,
    });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'gone' } });
  });

  it('never throws, even when the database does', async () => {
    const prisma = {
      deviceToken: {
        findMany: vi.fn().mockRejectedValue(new Error('db down')),
      },
    } as unknown as PrismaService;
    const service = new PushService(
      prisma,
      {} as WebPushClient,
      {} as FcmClient,
    );
    expect(await service.broadcast({ title: 't', body: 'b' })).toEqual({
      sent: 0,
      failed: 0,
      skipped: 0,
    });
  });
});
