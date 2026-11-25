import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

// Ported from the old app's tests/features/notifications/web-push.server.test.ts (register, update, unregister).
describe('Devices (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  const register = (body: object, as = owner) =>
    t.http().post('/v1/devices').set(bearer(as)).send(body);
  const web = (token: string, extra: object = {}) => ({
    platform: 'web_push',
    token,
    p256dh: 'p256',
    auth: 'auth',
    ...extra,
  });

  it('registers a web push subscription with its keys and user agent', async () => {
    const res = await register(
      web('https://web.push.apple.com/test-endpoint', {
        userAgent: 'iPhone Test',
      }),
    ).expect(200);
    const row = await t.prisma.deviceToken.findUniqueOrThrow({
      where: { id: res.body.id },
    });
    expect(row).toMatchObject({
      staffId: owner.staff.id,
      platform: 'web_push',
      token: 'https://web.push.apple.com/test-endpoint',
      p256dh: 'p256',
      authKey: 'auth',
      userAgent: 'iPhone Test',
    });
  });

  it('updates the keys when the same endpoint registers again, without adding a second device', async () => {
    const first = (
      await register(web('https://web.push.apple.com/x')).expect(200)
    ).body;
    const second = (
      await register(
        web('https://web.push.apple.com/x', {
          p256dh: 'new-p256dh',
          auth: 'new-auth',
        }),
      ).expect(200)
    ).body;
    expect(second.id).toBe(first.id);
    expect(await t.prisma.deviceToken.count()).toBe(1);
    expect(
      await t.prisma.deviceToken.findUniqueOrThrow({ where: { id: first.id } }),
    ).toMatchObject({
      p256dh: 'new-p256dh',
      authKey: 'new-auth',
      userAgent: null,
    });
  });

  it('moves a device to whoever registers it last (a phone handed over)', async () => {
    const noa = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    const id = (await register(web('https://push.test/shared')).expect(200))
      .body.id;
    await register(web('https://push.test/shared'), noa).expect(200);
    expect(
      (await t.prisma.deviceToken.findUniqueOrThrow({ where: { id } })).staffId,
    ).toBe(noa.staff.id);
  });

  it('accepts native tokens without keys, and validates web push registrations', async () => {
    await register({ platform: 'apns', token: 'apns-device-token' }).expect(
      200,
    );
    await register({ platform: 'fcm', token: 'fcm-registration-token' }).expect(
      200,
    );
    const missing = await register({
      platform: 'web_push',
      token: 'https://push.test/x',
    }).expect(400);
    expect(
      missing.body.errors.map((e: { path: string }) => e.path).sort(),
    ).toEqual(['auth', 'p256dh']);
    expect(
      (await register(web('not-a-url')).expect(400)).body.errors[0].path,
    ).toBe('token');
    await register({ platform: 'sms', token: 'x' }).expect(400);
    await register({ platform: 'fcm', token: '' }).expect(400);
  });

  it('lets a member unregister their own device, and only theirs', async () => {
    const noa = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    const mine = (await register(web('https://push.test/mine')).expect(200))
      .body.id;
    await t.http().delete(`/v1/devices/${mine}`).set(bearer(noa)).expect(404);
    await t.http().delete(`/v1/devices/${mine}`).set(bearer(owner)).expect(204);
    expect(
      (
        await t
          .http()
          .delete(`/v1/devices/${mine}`)
          .set(bearer(owner))
          .expect(404)
      ).body.code,
    ).toBe('device_not_found');
  });

  it('hands the browser the public VAPID key, or null when web push is not configured', async () => {
    expect(
      (
        await t
          .http()
          .get('/v1/devices/vapid-key')
          .set(bearer(owner))
          .expect(200)
      ).body,
    ).toEqual({ publicKey: 'test-vapid-public-key' });
    t.webPush.publicKey = null;
    expect(
      (
        await t
          .http()
          .get('/v1/devices/vapid-key')
          .set(bearer(owner))
          .expect(200)
      ).body,
    ).toEqual({ publicKey: null });
  });

  it('sends a test push to the caller’s devices only', async () => {
    const noa = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    await register(web('https://push.test/owner-1')).expect(200);
    await register(web('https://push.test/owner-2')).expect(200);
    await register(web('https://push.test/noa'), noa).expect(200);
    expect(
      (await t.http().post('/v1/devices/test').set(bearer(owner)).expect(200))
        .body,
    ).toEqual({ sent: 2 });
    expect(t.webPush.sent.map((s) => s.target.endpoint).sort()).toEqual([
      'https://push.test/owner-1',
      'https://push.test/owner-2',
    ]);
    expect(t.webPush.sent[0]!.payload).toMatchObject({
      tag: 'test-push',
      url: '/notifications',
    });
  });

  it('pushes to Android and iOS apps through FCM, and forgets a token Firebase rejects', async () => {
    await register({ platform: 'fcm', token: 'fcm-android' }).expect(200);
    await register({ platform: 'fcm', token: 'fcm-ios' }).expect(200);
    await register({ platform: 'fcm', token: 'fcm-old' }).expect(200);
    t.fcm.gone.add('fcm-old');
    expect(
      (await t.http().post('/v1/devices/test').set(bearer(owner)).expect(200))
        .body,
    ).toEqual({ sent: 2 });
    expect(t.fcm.sent.map((s) => s.token).sort()).toEqual([
      'fcm-android',
      'fcm-ios',
    ]);
    expect(t.fcm.sent[0]!.payload).toMatchObject({ tag: 'test-push' });
    expect(
      (await t.prisma.deviceToken.findMany()).map((d) => d.token).sort(),
    ).toEqual(['fcm-android', 'fcm-ios']);
  });

  it('skips FCM devices while Firebase is not configured', async () => {
    await register({ platform: 'fcm', token: 'fcm-android' }).expect(200);
    t.fcm.configured = false;
    expect(
      (await t.http().post('/v1/devices/test').set(bearer(owner)).expect(200))
        .body,
    ).toEqual({ sent: 0 });
    expect(t.fcm.sent).toEqual([]);
    expect(await t.prisma.deviceToken.count()).toBe(1);
  });

  it('forgets a subscription once the push service says it is gone', async () => {
    await register(web('https://push.test/alive')).expect(200);
    await register(web('https://push.test/expired')).expect(200);
    t.webPush.gone.add('https://push.test/expired');
    expect(
      (await t.http().post('/v1/devices/test').set(bearer(owner)).expect(200))
        .body,
    ).toEqual({ sent: 1 });
    expect((await t.prisma.deviceToken.findMany()).map((d) => d.token)).toEqual(
      ['https://push.test/alive'],
    );
  });

  it('needs a token on every route', async () => {
    await t
      .http()
      .post('/v1/devices')
      .send(web('https://x.test/y'))
      .expect(401);
    await t.http().get('/v1/devices/vapid-key').expect(401);
  });
});
