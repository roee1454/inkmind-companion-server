import { EventsService } from '../src/platform/events/events.service.js';
import type { DomainEvent } from '../src/platform/events/domain-event.js';
import { NotificationsService } from '../src/domain/notifications/notifications.service.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Notifications and devices (e2e)', () => {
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

  const get = (path: string) => t.http().get(`/v1${path}`).set(bearer(owner));
  const post = (path: string, body: object = {}) =>
    t.http().post(`/v1${path}`).set(bearer(owner)).send(body);
  const service = () => t.app.get(NotificationsService);
  const seed = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await t.prisma.notification.create({
        data: {
          title: `n${i}`,
          message: 'm',
          type: 'info',
          createdAt: new Date(Date.UTC(2026, 10, 1, 10, i)),
        },
      });
    }
  };

  describe('the list', () => {
    it('lists newest first, filters by kind, and pages without repeats', async () => {
      await seed(5);
      await service().createWhatsAppMessage({
        sender: 'נועה',
        preview: 'שלום',
        conversationId: 'c1',
      });
      const all = (await get('/notifications?limit=4').expect(200)).body;
      expect(all.items).toHaveLength(4);
      expect(all.items[0]).toMatchObject({
        title: 'נועה',
        message: 'שלום',
        kind: 'whatsapp_message',
        type: 'info',
        link: '/conversations/c1',
        read: false,
      });
      const rest = (
        await get(`/notifications?limit=4&cursor=${all.nextCursor}`).expect(200)
      ).body;
      expect(rest.nextCursor).toBeNull();
      expect(
        [...all.items, ...rest.items].map((n: { id: string }) => n.id),
      ).toHaveLength(6);

      const whatsapp = (
        await get('/notifications?kind=whatsapp_message').expect(200)
      ).body;
      expect(whatsapp.items.map((n: { title: string }) => n.title)).toEqual([
        'נועה',
      ]);
      await get('/notifications?kind=other').expect(400);
      expect(
        (await get('/notifications?cursor=garbage').expect(400)).body.code,
      ).toBe('invalid_cursor');
    });

    it('counts unread, overall and by kind', async () => {
      await seed(3);
      await service().createWhatsAppMessage({
        sender: 'א',
        preview: 'ב',
        conversationId: 'c1',
      });
      expect(
        (await get('/notifications/unread-count').expect(200)).body,
      ).toEqual({ count: 4 });
      expect(
        (await get('/notifications/unread-count?kind=system').expect(200)).body,
      ).toEqual({ count: 3 });
      expect(
        (
          await get('/notifications/unread-count?kind=whatsapp_message').expect(
            200,
          )
        ).body,
      ).toEqual({ count: 1 });
    });
  });

  describe('read and delete', () => {
    it('marks read by id, by kind, or all, and reports how many it changed', async () => {
      await seed(4);
      await service().createWhatsAppMessage({
        sender: 'א',
        preview: 'ב',
        conversationId: 'c1',
      });
      const ids = (await get('/notifications').expect(200)).body.items.map(
        (n: { id: string }) => n.id,
      ) as string[];

      expect(
        (
          await post('/notifications/read', { ids: [ids[1], ids[2]] }).expect(
            200,
          )
        ).body,
      ).toEqual({ affected: 2 });
      expect(
        (await post('/notifications/read', { ids: [ids[1]] }).expect(200)).body,
      ).toEqual({ affected: 0 });
      expect(
        (
          await post('/notifications/read', {
            kind: 'whatsapp_message',
          }).expect(200)
        ).body,
      ).toEqual({ affected: 1 });
      expect(
        (await post('/notifications/read', { all: true }).expect(200)).body,
      ).toEqual({ affected: 2 });
      expect(
        (await get('/notifications/unread-count').expect(200)).body,
      ).toEqual({ count: 0 });
    });

    it('refuses an empty or ambiguous selector, so nothing is changed by accident', async () => {
      await seed(2);
      for (const path of ['/notifications/read', '/notifications/delete']) {
        expect((await post(path, {}).expect(400)).body.code).toBe(
          'validation_failed',
        );
        await post(path, { ids: ['x'], all: true }).expect(400);
        await post(path, { ids: [] }).expect(400);
      }
      expect(await t.prisma.notification.count()).toBe(2);
      expect(await t.prisma.notification.count({ where: { read: true } })).toBe(
        0,
      );
    });

    it('deletes one, some, one kind, or everything', async () => {
      await seed(5);
      await service().createWhatsAppMessage({
        sender: 'א',
        preview: 'ב',
        conversationId: 'c1',
      });
      const ids = (await get('/notifications').expect(200)).body.items.map(
        (n: { id: string }) => n.id,
      ) as string[];
      await t
        .http()
        .delete(`/v1/notifications/${ids[0]}`)
        .set(bearer(owner))
        .expect(204);
      expect(
        (
          await t
            .http()
            .delete(`/v1/notifications/${ids[0]}`)
            .set(bearer(owner))
            .expect(404)
        ).body.code,
      ).toBe('notification_not_found');
      expect(
        (
          await post('/notifications/delete', {
            ids: [ids[1], ids[2], 'ghost'],
          }).expect(200)
        ).body,
      ).toEqual({ affected: 2 });
      // ids[0] was the newest (the WhatsApp one); three of the five seeded system notifications remain.
      expect(
        (await post('/notifications/delete', { kind: 'system' }).expect(200))
          .body,
      ).toEqual({ affected: 3 });
      expect(await t.prisma.notification.count()).toBe(0);
      await seed(2);
      expect(
        (await post('/notifications/delete', { all: true }).expect(200)).body,
      ).toEqual({ affected: 2 });
    });

    it('announces creation and changes on the event stream, and nothing when nothing changed', async () => {
      const seen: DomainEvent[] = [];
      const sub = t.app
        .get(EventsService)
        .stream.subscribe((e) => seen.push(e));
      await service().create({ title: 'ת', message: 'ה', type: 'warning' });
      const [created] = (await get('/notifications').expect(200)).body.items;
      await post('/notifications/read', { all: true }).expect(200);
      await post('/notifications/read', { all: true }).expect(200);
      await t
        .http()
        .delete(`/v1/notifications/${created.id}`)
        .set(bearer(owner))
        .expect(204);
      sub.unsubscribe();
      expect(seen.filter((e) => e.type !== 'data.changed')).toEqual([
        { type: 'notification.created', notificationId: created.id },
        { type: 'notification.changed' },
        { type: 'notification.changed' },
      ]);
    });
  });

  describe('push on creation', () => {
    const registerWebDevice = (as: SessionBody, endpoint: string) =>
      t
        .http()
        .post('/v1/devices')
        .set(bearer(as))
        .send({
          platform: 'web_push',
          token: endpoint,
          p256dh: 'p',
          auth: 'a',
          userAgent: 'iPhone Test',
        })
        .expect(200);
    const settle = () => new Promise((r) => setTimeout(r, 30));

    it('pushes a system notification to every registered device, opening its link', async () => {
      await registerWebDevice(owner, 'https://push.test/one');
      await registerWebDevice(owner, 'https://push.test/two');
      await service().create({
        title: 'סוכן ה-AI הופעל',
        message: 'הבוט חזר',
        type: 'info',
        link: '/settings/customer-bot',
      });
      await settle();
      expect(t.webPush.sent.map((s) => s.target.endpoint).sort()).toEqual([
        'https://push.test/one',
        'https://push.test/two',
      ]);
      expect(t.webPush.sent[0]!.payload).toEqual({
        title: 'סוכן ה-AI הופעל',
        body: 'הבוט חזר',
        url: '/settings/customer-bot',
      });
    });

    it('sends nothing to the devices of a deactivated member, and sends again once they are active', async () => {
      const noa = await addMember(t, owner, { name: 'Noa Artist', email: 'noa@studio.test' });
      await registerWebDevice(owner, 'https://push.test/owner');
      await registerWebDevice(noa, 'https://push.test/noa');
      const notify = async () => {
        await service().create({ title: 'כרטיס חדש', message: 'מחכה להחלטה', type: 'info' });
        await settle();
      };
      const endpoints = () => t.webPush.sent.map((p) => p.target.endpoint).sort();
      await t.prisma.staff.update({ where: { id: noa.staff.id }, data: { active: false } });
      await notify();
      expect(endpoints()).toEqual(['https://push.test/owner']);
      await t.prisma.staff.update({ where: { id: noa.staff.id }, data: { active: true } });
      await notify();
      expect(endpoints()).toEqual(['https://push.test/noa', 'https://push.test/owner', 'https://push.test/owner']);
    });

    it('pushes a WhatsApp message with the sender before the text and the conversation as the link', async () => {
      await registerWebDevice(owner, 'https://push.test/one');
      await service().createWhatsAppMessage({
        sender: 'נועה',
        preview: 'שלום',
        conversationId: 'c9',
      });
      await settle();
      expect(t.webPush.sent[0]!.payload).toEqual({
        title: 'INKMIND',
        body: '\u200Fנועה: שלום',
        url: '/conversations/c9',
      });
    });

    it('still creates the notification when pushing is impossible', async () => {
      t.webPush.configured = false;
      await registerWebDevice(owner, 'https://push.test/one');
      await service().create({ title: 'ת', message: 'ה', type: 'info' });
      await settle();
      expect(t.webPush.sent).toHaveLength(0);
      expect(await t.prisma.notification.count()).toBe(1);
    });
  });
});
