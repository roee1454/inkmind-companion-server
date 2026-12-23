import {
  reaches,
  type NotificationReader,
} from '../src/domain/notifications/audience/audience.rules.js';
import { conversationLink } from '../src/domain/notifications/notifications.rules.js';
import { NotificationsService } from '../src/domain/notifications/notifications.service.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

type Level = NotificationReader['level'];
const LEVELS: Level[] = ['mine', 'system', 'everything'];

describe('Who a notification reaches (BC-110, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let noa: SessionBody;
  let dana: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    noa = await addMember(t, owner, { name: 'Noa Artist', email: 'noa@studio.test' });
    dana = await addMember(t, owner, { name: 'Dana Artist', email: 'dana@studio.test' });
  });
  afterAll(() => t.close());

  const service = () => t.app.get(NotificationsService);
  const get = (as: SessionBody, path: string) => t.http().get(`/v1${path}`).set(bearer(as));
  const post = (as: SessionBody, path: string, body: object) => t.http().post(`/v1${path}`).set(bearer(as)).send(body);
  const choose = (as: SessionBody, of: SessionBody, body: object) => t.http().patch(`/v1/staff/${of.staff.id}`).set(bearer(as)).send(body);
  const setLevel = (who: SessionBody, notificationLevel: Level) => t.prisma.staff.update({ where: { id: who.staff.id }, data: { notificationLevel } });
  const titles = async (as: SessionBody, query = '') =>
    ((await get(as, `/notifications${query}`).expect(200)).body.items as { title: string }[]).map((n) => n.title).sort();
  const concernsOf = async (title: string) => (await t.prisma.notification.findFirstOrThrow({ where: { title } })).concerns;
  const system = (title: string, more: Partial<Parameters<NotificationsService['create']>[0]> = {}) =>
    service().create({ title, message: 'm', type: 'info', ...more });

  /** A customer who writes on WhatsApp, with one conversation. */
  const customerWithConversation = async () => {
    const customer = await makeCustomer(t);
    const conversation = await makeConversation(t, customer.id);
    return { customer, conversation };
  };

  describe('who it concerns', () => {
    it('concerns the artists of the customer’s open matters: an appointment, a booking request, a project', async () => {
      const booked = await customerWithConversation();
      await makeAppointment(t, booked.customer.id, { staffId: noa.staff.id, status: 'confirmed' });
      const asking = await customerWithConversation();
      await t.prisma.bookingRequest.create({ data: { customerId: asking.customer.id, conversationId: asking.conversation.id, staffId: dana.staff.id, state: 'awaiting_estimate' } });
      const inProject = await customerWithConversation();
      await makeProject(t, inProject.customer.id, { primaryStaffId: noa.staff.id, stage: 'in_progress' });
      await makeAppointment(t, inProject.customer.id, { staffId: dana.staff.id, status: 'pending' });

      await system('booked', { link: conversationLink(booked.conversation.id) });
      await system('asking', { link: conversationLink(asking.conversation.id) });
      await service().createWhatsAppMessage({ sender: 'both', preview: 'p', conversationId: inProject.conversation.id });

      expect(await concernsOf('booked')).toEqual([noa.staff.id]);
      expect(await concernsOf('asking')).toEqual([dana.staff.id]);
      expect(await concernsOf('both')).toEqual([dana.staff.id, noa.staff.id].sort());
    });

    it('a customer with no open matter is still the customer of the artist who saw them last', async () => {
      const back = await customerWithConversation();
      await makeAppointment(t, back.customer.id, { staffId: dana.staff.id, status: 'completed', chargeWaived: true, startTime: new Date('2026-09-01T10:00:00Z') });
      await makeAppointment(t, back.customer.id, { staffId: noa.staff.id, status: 'completed', chargeWaived: true, startTime: new Date('2026-11-01T10:00:00Z') });
      await makeAppointment(t, back.customer.id, { staffId: dana.staff.id, status: 'cancelled', startTime: new Date('2026-12-01T10:00:00Z') });
      await service().createWhatsAppMessage({ sender: 'back', preview: 'p', conversationId: back.conversation.id });
      expect(await concernsOf('back')).toEqual([noa.staff.id]);
    });

    it('concerns nobody in particular: a new customer, a studio matter, an unknown conversation', async () => {
      const fresh = await customerWithConversation();
      await service().createWhatsAppMessage({ sender: 'fresh', preview: 'p', conversationId: fresh.conversation.id });
      await system('account', { link: '/settings/whatsapp' });
      await system('ghost', { link: conversationLink('no-such-conversation') });
      for (const title of ['fresh', 'account', 'ghost']) expect(await concernsOf(title)).toEqual([]);
    });

    it('takes the customer and the staff from its cause when the link is not a conversation', async () => {
      const { customer } = await customerWithConversation();
      await makeAppointment(t, customer.id, { staffId: noa.staff.id, status: 'confirmed' });
      await system('by customer', { link: '/calendar', about: { customerId: customer.id } });
      await system('by staff', { link: '/calendar', about: { staffIds: [dana.staff.id, null, dana.staff.id] } });
      await system('by both', { link: '/calendar', about: { customerId: customer.id, staffIds: [dana.staff.id] } });
      expect(await concernsOf('by customer')).toEqual([noa.staff.id]);
      expect(await concernsOf('by staff')).toEqual([dana.staff.id]);
      expect(await concernsOf('by both')).toEqual([dana.staff.id, noa.staff.id].sort());
    });

    it('leaves out a member who is not active, so the managers take what was theirs', async () => {
      const { customer, conversation } = await customerWithConversation();
      await makeAppointment(t, customer.id, { staffId: noa.staff.id, status: 'confirmed' });
      await t.prisma.staff.update({ where: { id: noa.staff.id }, data: { active: false } });
      await system('orphan', { link: conversationLink(conversation.id) });
      expect(await concernsOf('orphan')).toEqual([]);
    });

    it('an appointment made or changed in the app concerns its artist, and the one it moved from', async () => {
      const { customer } = await customerWithConversation();
      const created = await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({ customerId: customer.id, staffId: noa.staff.id, startTime: '2027-01-12T10:00:00.000Z', durationMinutes: 60, kind: 'session', status: 'confirmed', allowException: true })
        .expect(201);
      expect(await concernsOf('נקבע תור חדש')).toEqual([noa.staff.id]);
      await t.http().patch(`/v1/appointments/${created.body.id}`).set(bearer(owner)).send({ staffId: dana.staff.id, allowException: true }).expect(200);
      expect(await concernsOf('תור עבר למקעקע אחר')).toEqual([dana.staff.id, noa.staff.id].sort());
    });

    it('a move to another artist concerns the one who had it too, for an appointment and for a project', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id, { primaryStaffId: noa.staff.id });
      const a = await makeAppointment(t, customer.id, { projectId: project.id, staffId: noa.staff.id, status: 'completed', chargeWaived: true, startTime: new Date('2026-09-01T10:00:00Z') });
      const both = [dana.staff.id, noa.staff.id].sort();
      await post(owner, `/projects/${project.id}/artist`, { staffId: dana.staff.id }).expect((r) => expect(r.status).toBeLessThan(300));
      expect(await concernsOf('פרויקט עבר למקעקע אחר')).toEqual(both);
      await post(owner, `/appointments/${a.id}/artist`, { staffId: dana.staff.id }).expect((r) => expect(r.status).toBeLessThan(300));
      expect(await concernsOf('תור עבר למקעקע אחר')).toEqual(both);
    });
  });

  describe('what each member lists, counts, reads and deletes', () => {
    /** Five notifications: about Noa's customer (system and WhatsApp), about Dana's (WhatsApp), and two that concern nobody. */
    const seed = async () => {
      const noas = await customerWithConversation();
      await makeAppointment(t, noas.customer.id, { staffId: noa.staff.id, status: 'confirmed' });
      const danas = await customerWithConversation();
      await makeAppointment(t, danas.customer.id, { staffId: dana.staff.id, status: 'confirmed' });
      const fresh = await customerWithConversation();
      await system('noa-system', { link: conversationLink(noas.conversation.id) });
      await service().createWhatsAppMessage({ sender: 'noa-whatsapp', preview: 'p', conversationId: noas.conversation.id });
      await service().createWhatsAppMessage({ sender: 'dana-whatsapp', preview: 'p', conversationId: danas.conversation.id });
      await service().createWhatsAppMessage({ sender: 'fresh-whatsapp', preview: 'p', conversationId: fresh.conversation.id });
      await system('studio-system', { link: '/settings/whatsapp' });
    };

    it('lists and counts, for every role and level, exactly what the rule says reaches them', async () => {
      await seed();
      const rows = await t.prisma.notification.findMany();
      expect(rows).toHaveLength(5);
      for (const who of [owner, noa, dana])
        for (const level of LEVELS) {
          await setLevel(who, level);
          const reader: NotificationReader = { id: who.staff.id, role: who.staff.role as NotificationReader['role'], level };
          const expected = rows.filter((n) => reaches(reader, n)).map((n) => n.title).sort();
          expect(await titles(who), `${who.staff.name} at ${level}`).toEqual(expected);
          expect((await get(who, '/notifications/unread-count').expect(200)).body).toEqual({ count: expected.length });
        }
    });

    it('an artist at each level: only theirs, then every system notification, then everything', async () => {
      await seed();
      await setLevel(noa, 'mine');
      expect(await titles(noa)).toEqual(['noa-system', 'noa-whatsapp']);
      await setLevel(noa, 'system');
      expect(await titles(noa)).toEqual(['noa-system', 'noa-whatsapp', 'studio-system']);
      expect(await titles(noa, '?kind=whatsapp_message')).toEqual(['noa-whatsapp']);
      await setLevel(noa, 'everything');
      expect(await titles(noa)).toHaveLength(5);
    });

    it('an owner who chose only theirs also takes what concerns nobody', async () => {
      await seed();
      await setLevel(owner, 'mine');
      expect(await titles(owner)).toEqual(['fresh-whatsapp', 'studio-system']);
    });

    it('"all" reads and deletes only what reaches the caller, and one that does not reach them is not found', async () => {
      await seed();
      await setLevel(noa, 'mine');
      expect((await post(noa, '/notifications/read', { all: true }).expect(200)).body).toEqual({ affected: 2 });
      expect((await get(owner, '/notifications/unread-count').expect(200)).body).toEqual({ count: 3 });

      const danas = await t.prisma.notification.findFirstOrThrow({ where: { title: 'dana-whatsapp' } });
      expect((await post(noa, '/notifications/read', { ids: [danas.id] }).expect(200)).body).toEqual({ affected: 0 });
      expect((await t.http().delete(`/v1/notifications/${danas.id}`).set(bearer(noa)).expect(404)).body.code).toBe('notification_not_found');
      expect((await post(noa, '/notifications/delete', { kind: 'whatsapp_message' }).expect(200)).body).toEqual({ affected: 1 });
      expect((await post(noa, '/notifications/delete', { all: true }).expect(200)).body).toEqual({ affected: 1 });
      expect((await t.prisma.notification.findMany()).map((n) => n.title).sort()).toEqual(['dana-whatsapp', 'fresh-whatsapp', 'studio-system']);
    });
  });

  describe('the push', () => {
    const registerWebDevice = (as: SessionBody, endpoint: string) =>
      t.http().post('/v1/devices').set(bearer(as)).send({ platform: 'web_push', token: endpoint, p256dh: 'p', auth: 'a', userAgent: 'iPhone Test' }).expect(200);
    const settle = () => new Promise((r) => setTimeout(r, 30));
    const pushed = async (act: () => Promise<void>) => {
      t.webPush.sent.length = 0;
      await act();
      await settle();
      return t.webPush.sent.map((p) => p.target.endpoint.replace('https://push.test/', '')).sort();
    };

    beforeEach(async () => {
      await registerWebDevice(owner, 'https://push.test/owner');
      await registerWebDevice(noa, 'https://push.test/noa');
      await registerWebDevice(dana, 'https://push.test/dana');
    });

    it('goes to the members the notification reaches, at the level each chose', async () => {
      const noas = await customerWithConversation();
      await makeAppointment(t, noas.customer.id, { staffId: noa.staff.id, status: 'confirmed' });
      const fresh = await customerWithConversation();
      await setLevel(owner, 'mine');
      await setLevel(noa, 'mine');
      await setLevel(dana, 'system');

      expect(await pushed(() => service().createWhatsAppMessage({ sender: 's', preview: 'p', conversationId: noas.conversation.id }))).toEqual(['noa']);
      expect(await pushed(() => system('about noa', { link: conversationLink(noas.conversation.id) }))).toEqual(['dana', 'noa']);
      expect(await pushed(() => service().createWhatsAppMessage({ sender: 's', preview: 'p', conversationId: fresh.conversation.id }))).toEqual(['owner']);
      expect(await pushed(() => system('studio', { link: '/settings/whatsapp' }))).toEqual(['dana', 'owner']);
    });

    it('a member who turned notifications off gets no push, still lists them, and a device that alerts by itself is told nothing', async () => {
      await choose(noa, noa, { notificationsEnabled: false }).expect(200);
      expect(await pushed(() => system('quiet'))).toEqual(['dana', 'owner']);
      expect(await titles(noa)).toEqual(['quiet']);
      expect((await get(noa, '/notifications/unread-count').expect(200)).body).toEqual({ count: 1 });
      expect(await titles(noa, '?alerting=true')).toEqual([]);
      expect(await titles(dana, '?alerting=true')).toEqual(['quiet']);
      await get(noa, '/notifications?alerting=maybe').expect(400);

      await choose(noa, noa, { notificationsEnabled: true }).expect(200);
      expect(await pushed(() => system('loud'))).toEqual(['dana', 'noa', 'owner']);
      expect(await titles(noa, '?alerting=true')).toEqual(['loud', 'quiet']);
    });

    it('the test push reaches the member’s own devices even while their notifications are off', async () => {
      await choose(noa, noa, { notificationsEnabled: false }).expect(200);
      expect(await pushed(async () => void (await t.http().post('/v1/devices/test').set(bearer(noa)).expect(200)))).toEqual(['noa']);
    });
  });

  describe('the choice', () => {
    it('starts as everything and on, for a new member and in the list of the team', async () => {
      const team = (await get(owner, '/staff').expect(200)).body as { id: string; notificationLevel: string; notificationsEnabled: boolean }[];
      expect(team).toHaveLength(3);
      for (const member of team) expect(member).toMatchObject({ notificationLevel: 'everything', notificationsEnabled: true });
    });

    it('a member changes their own, an admin changes anyone’s, and another member cannot', async () => {
      expect((await choose(noa, noa, { notificationLevel: 'mine', notificationsEnabled: false }).expect(200)).body).toMatchObject({ notificationLevel: 'mine', notificationsEnabled: false });
      expect((await choose(owner, noa, { notificationLevel: 'system' }).expect(200)).body).toMatchObject({ notificationLevel: 'system', notificationsEnabled: false });
      expect((await choose(dana, noa, { notificationLevel: 'everything' }).expect(403)).body.code).toBe('forbidden');
      await choose(noa, noa, { notificationLevel: 'loud' }).expect(400);
      expect(await t.prisma.staff.findUniqueOrThrow({ where: { id: noa.staff.id } })).toMatchObject({ notificationLevel: 'system', notificationsEnabled: false });
    });
  });
});
