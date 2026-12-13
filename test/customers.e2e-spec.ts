import { EventsService } from '../src/platform/events/events.service.js';
import type { DomainEvent } from '../src/platform/events/domain-event.js';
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

describe('Customers (e2e)', () => {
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

  const create = (body: object, as = owner) =>
    t.http().post('/v1/customers').set(bearer(as)).send(body);
  const list = (query = '', as = owner) =>
    t.http().get(`/v1/customers${query}`).set(bearer(as));

  describe('creating and editing', () => {
    it('stores the phone as E.164 whatever format it came in, and clears empty text', async () => {
      const res = await create({
        phone: '052-811-4746',
        name: '  נועה כהן  ',
        email: '  ',
        source: 'instagram',
      }).expect(201);
      expect(res.body).toMatchObject({
        phone: '+972528114746',
        name: 'נועה כהן',
        email: null,
        source: 'instagram',
        isVip: false,
        lifecycle: 'lead',
        healthDeclarationSigned: false,
      });
    });

    it('refuses the same number in another format with a clear code', async () => {
      await create({ phone: '0528114746' }).expect(201);
      for (const phone of ['+972528114746', '972528114746', '052 811 4746']) {
        const res = await create({ phone }).expect(409);
        expect(res.body.code).toBe('phone_taken');
      }
    });

    it('needs a phone', async () => {
      expect(
        (await create({ name: 'x' }).expect(400)).body.errors[0].path,
      ).toBe('phone');
      expect(
        (await create({ phone: '  ' }).expect(400)).body.errors[0].message,
      ).toBe('נא להזין מספר טלפון');
    });

    it('changes only the fields sent, canonicalizes a new phone, and keeps health details', async () => {
      const made = (
        await create({
          phone: '0501234567',
          name: 'דני',
          isVip: true,
          allergies: 'לטקס',
          healthDeclarationAnswers: { smoker: false, notes: ['a', 'b'] },
        }).expect(201)
      ).body;
      const patched = await t
        .http()
        .patch(`/v1/customers/${made.id}`)
        .set(bearer(owner))
        .send({ phone: '050-999-8888', name: '' })
        .expect(200);
      expect(patched.body).toMatchObject({
        phone: '+972509998888',
        name: null,
        isVip: true,
        allergies: 'לטקס',
        healthDeclarationAnswers: { smoker: false, notes: ['a', 'b'] },
      });
      const cleared = await t
        .http()
        .patch(`/v1/customers/${made.id}`)
        .set(bearer(owner))
        .send({
          healthDeclarationAnswers: null,
          healthDeclarationSigned: true,
          healthDeclarationDate: '2026-11-01T10:00:00.000Z',
        })
        .expect(200);
      expect(cleared.body).toMatchObject({
        healthDeclarationAnswers: null,
        healthDeclarationSigned: true,
        healthDeclarationDate: '2026-11-01T10:00:00.000Z',
      });
    });

    it('refuses to move a customer onto another customer’s number', async () => {
      await create({ phone: '0501111111' }).expect(201);
      const other = (await create({ phone: '0502222222' }).expect(201)).body;
      expect(
        (
          await t
            .http()
            .patch(`/v1/customers/${other.id}`)
            .set(bearer(owner))
            .send({ phone: '+972501111111' })
            .expect(409)
        ).body.code,
      ).toBe('phone_taken');
    });

    it('answers 404 for an unknown customer and announces changes on the event stream', async () => {
      await t
        .http()
        .patch('/v1/customers/nope')
        .set(bearer(owner))
        .send({ name: 'x' })
        .expect(404);
      await t.http().get('/v1/customers/nope').set(bearer(owner)).expect(404);
      const seen: DomainEvent[] = [];
      const sub = t.app
        .get(EventsService)
        .stream.subscribe((e) => seen.push(e));
      const made = (await create({ phone: '0503333333' }).expect(201)).body;
      await t
        .http()
        .patch(`/v1/customers/${made.id}`)
        .set(bearer(owner))
        .send({ name: 'x' })
        .expect(200);
      sub.unsubscribe();
      // data.changed has its own test; this one is about the domain events.
      expect(seen.filter((e) => e.type !== 'data.changed')).toEqual([
        { type: 'customer.updated', customerId: made.id },
        { type: 'customer.updated', customerId: made.id },
      ]);
    });
  });

  describe('listing', () => {
    it('lists the last updated first and pages without gaps or repeats, even when many share a timestamp', async () => {
      const same = new Date('2026-11-01T10:00:00.000Z');
      const rows = await Promise.all(
        Array.from({ length: 5 }, () => makeCustomer(t, { updatedAt: same })),
      );
      await t.prisma.customer.update({
        where: { id: rows[2]!.id },
        data: { name: 'newest' },
      });

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res: {
          body: { items: { id: string }[]; nextCursor: string | null };
        } = await list(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`).expect(
          200,
        );
        seen.push(...res.body.items.map((c) => c.id));
        cursor = res.body.nextCursor;
        pages += 1;
      } while (cursor);
      expect(pages).toBe(3);
      expect(seen[0]).toBe(rows[2]!.id);
      expect(new Set(seen).size).toBe(5);
    });

    it('returns only what changed since a moment', async () => {
      const old = await makeCustomer(t, {
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      });
      const fresh = await makeCustomer(t, {
        updatedAt: new Date('2026-06-01T00:00:00Z'),
      });
      const res = await list('?updatedSince=2026-03-01T00:00:00.000Z').expect(
        200,
      );
      expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([
        fresh.id,
      ]);
      expect(old.id).not.toBe(fresh.id);
    });

    it('searches name, email and phone in any format, and can page through the results', async () => {
      await makeCustomer(t, {
        name: 'נועה כהן',
        phone: '+972521113333',
        email: 'noa@x.com',
      });
      await makeCustomer(t, { name: 'דני לוי', phone: '+972501234567' });
      const ids = async (q: string) =>
        (await list(`?q=${encodeURIComponent(q)}`).expect(200)).body.items.map(
          (c: { name: string }) => c.name,
        );
      expect(await ids('נוע')).toEqual(['נועה כהן']);
      expect(await ids('052-111')).toEqual(['נועה כהן']);
      expect(await ids('+97250')).toEqual(['דני לוי']);
      expect(await ids('1113333')).toEqual(['נועה כהן']);
      expect(await ids('NOA@X')).toEqual(['נועה כהן']);
      expect(await ids('דוד')).toEqual([]);

      const first = await list('?q=0&limit=1').expect(200);
      expect(first.body.items).toHaveLength(1);
      expect(first.body.nextCursor).toBe('1');
      expect(
        (await list('?q=0&limit=1&cursor=1').expect(200)).body.nextCursor,
      ).toBeNull();
    });

    it('sorts by name in Hebrew order with nameless customers last', async () => {
      await makeCustomer(t, { name: 'בני' });
      await makeCustomer(t, { name: null });
      await makeCustomer(t, { name: 'אבי' });
      expect(
        (await list('?sort=name').expect(200)).body.items.map(
          (c: { name: string | null }) => c.name,
        ),
      ).toEqual(['אבי', 'בני', null]);
    });

    it('rejects a bad cursor and bad limits', async () => {
      expect((await list('?cursor=garbage').expect(400)).body.code).toBe(
        'invalid_cursor',
      );
      expect((await list('?q=x&cursor=-3').expect(400)).body.code).toBe(
        'invalid_cursor',
      );
      await list('?limit=0').expect(400);
      await list('?limit=501').expect(400);
      await list('?sort=owes').expect(400);
    });
  });

  describe('who sees whom', () => {
    it('shows an artist only the customers they talk to or have an appointment with; admins see everyone', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      const mine = await makeCustomer(t, { name: 'שיחה שלי' });
      await makeConversation(t, mine.id, { assignedStaffId: artist.staff.id });
      const booked = await makeCustomer(t, { name: 'תור שלי' });
      await makeAppointment(t, booked.id, { staffId: artist.staff.id });
      const others = await makeCustomer(t, { name: 'של מישהו אחר' });
      await makeConversation(t, others.id, { assignedStaffId: owner.staff.id });
      const nobody = await makeCustomer(t, { name: 'ללא שיוך' });

      const names = async (as: SessionBody) =>
        (await list('?sort=name', as).expect(200)).body.items
          .map((c: { name: string }) => c.name)
          .sort();
      expect(await names(artist)).toEqual(['שיחה שלי', 'תור שלי'].sort());
      expect(await names(owner)).toHaveLength(4);
      await t
        .http()
        .get(`/v1/customers/${mine.id}`)
        .set(bearer(artist))
        .expect(200);
      await t
        .http()
        .get(`/v1/customers/${others.id}`)
        .set(bearer(artist))
        .expect(404);
      await t
        .http()
        .get(`/v1/customers/${nobody.id}`)
        .set(bearer(artist))
        .expect(404);
      await t
        .http()
        .patch(`/v1/customers/${others.id}`)
        .set(bearer(artist))
        .send({ name: 'x' })
        .expect(404);
    });
  });

  describe('lifecycle (derived from projects, never stored)', () => {
    it('is a lead with nothing in motion, a prospect with a quote out, a client after a completed session', async () => {
      const c = await makeCustomer(t);
      const lifecycleOf = async () =>
        (
          await t
            .http()
            .get(`/v1/customers/${c.id}`)
            .set(bearer(owner))
            .expect(200)
        ).body.lifecycle;
      expect(await lifecycleOf()).toBe('lead');

      const project = await makeProject(t, c.id, { stage: 'quoted' });
      expect(await lifecycleOf()).toBe('prospect');

      await makeAppointment(t, c.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        finalPrice: 800,
        startTime: new Date(),
      });
      expect(await lifecycleOf()).toBe('client');
    });

    it('calls a client dormant after the studio’s dormancy window, and reads that window from the project policy', async () => {
      const c = await makeCustomer(t);
      const project = await makeProject(t, c.id, { stage: 'completed' });
      const longAgo = new Date();
      longAgo.setMonth(longAgo.getMonth() - 14);
      await makeAppointment(t, c.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        finalPrice: 800,
        startTime: longAgo,
      });
      const lifecycleOf = async () =>
        (
          await t
            .http()
            .get(`/v1/customers/${c.id}`)
            .set(bearer(owner))
            .expect(200)
        ).body.lifecycle;
      expect(await lifecycleOf()).toBe('dormant');
      await t
        .http()
        .patch('/v1/settings/project-policy')
        .set(bearer(owner))
        .send({ dormantAfterMonths: 18 })
        .expect(200);
      expect(await lifecycleOf()).toBe('client');
    });
  });
});
