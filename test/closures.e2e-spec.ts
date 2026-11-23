import { domainError } from '../src/platform/common/errors/domain-error.js';
import { ClosuresService } from '../src/modules/closures/closures.service.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Studio closures (e2e)', () => {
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

  const add = (body: object, as = owner) =>
    t.http().post('/v1/closures').set(bearer(as)).send(body);

  it('creates closures and lists them by date', async () => {
    await add({ date: '2027-06-10', reason: 'חופשה' }).expect(201);
    const second = await add({ date: '2027-01-05', isRecurring: true }).expect(
      201,
    );
    expect(second.body).toMatchObject({
      date: '2027-01-05',
      reason: null,
      isRecurring: true,
      source: 'manual',
    });
    expect(
      (
        await t.http().get('/v1/closures').set(bearer(owner)).expect(200)
      ).body.map((c: { date: string }) => c.date),
    ).toEqual(['2027-01-05', '2027-06-10']);
  });

  it('rejects dates that are not real calendar dates', async () => {
    for (const date of [
      '2027-02-30',
      '2027-13-01',
      '10/06/2027',
      '',
      '2027-6-1',
    ]) {
      expect((await add({ date }).expect(400)).body.errors[0].path).toBe(
        'date',
      );
    }
  });

  it('batch-creates holidays once: picking the same ones again adds nothing', async () => {
    const items = [
      { date: '2027-10-11', reason: 'יום כיפור', source: 'hebcal' },
      { date: '2028-09-30', reason: 'יום כיפור', source: 'hebcal' },
    ];
    const first = await t
      .http()
      .post('/v1/closures/batch')
      .set(bearer(owner))
      .send({ items })
      .expect(201);
    expect(first.body).toHaveLength(2);
    const again = await t
      .http()
      .post('/v1/closures/batch')
      .set(bearer(owner))
      .send({
        items: [
          ...items,
          { date: '2029-09-19', reason: 'יום כיפור', source: 'hebcal' },
        ],
      })
      .expect(201);
    expect(again.body.map((c: { date: string }) => c.date)).toEqual([
      '2029-09-19',
    ]);
    expect(await t.prisma.studioClosure.count()).toBe(3);
    await t
      .http()
      .post('/v1/closures/batch')
      .set(bearer(owner))
      .send({ items: [] })
      .expect(400);
  });

  it('edits one closure, sets one reason on a group, and deletes', async () => {
    const a = (await add({ date: '2027-10-11', reason: 'x' }).expect(201)).body;
    const b = (await add({ date: '2028-09-30', reason: 'x' }).expect(201)).body;
    const moved = await t
      .http()
      .patch(`/v1/closures/${a.id}`)
      .set(bearer(owner))
      .send({ date: '2027-10-12', reason: null })
      .expect(200);
    expect(moved.body).toMatchObject({ date: '2027-10-12', reason: null });

    const group = await t
      .http()
      .patch('/v1/closures')
      .set(bearer(owner))
      .send({ ids: [a.id, b.id], reason: 'יום כיפור' })
      .expect(200);
    expect(group.body.map((c: { reason: string }) => c.reason)).toEqual([
      'יום כיפור',
      'יום כיפור',
    ]);

    await t
      .http()
      .delete(`/v1/closures/${a.id}`)
      .set(bearer(owner))
      .expect(204);
    expect(
      (
        await t
          .http()
          .delete(`/v1/closures/${a.id}`)
          .set(bearer(owner))
          .expect(404)
      ).body.code,
    ).toBe('closure_not_found');
    await t
      .http()
      .patch('/v1/closures/nope')
      .set(bearer(owner))
      .send({ reason: 'y' })
      .expect(404);
  });

  it('answers whether the studio is closed: exact dates once, recurring ones every year', async () => {
    await add({ date: '2027-06-10', reason: 'חופשה' }).expect(201);
    await add({
      date: '2027-01-05',
      reason: 'יום הולדת',
      isRecurring: true,
    }).expect(201);
    const closures = t.app.get(ClosuresService);
    expect(await closures.isClosedOn('2027-06-10')).toEqual({
      closed: true,
      reason: 'חופשה',
    });
    expect(await closures.isClosedOn('2028-06-10')).toEqual({
      closed: false,
      reason: null,
    });
    expect(await closures.isClosedOn('2031-01-05')).toEqual({
      closed: true,
      reason: 'יום הולדת',
    });
    expect(await closures.isClosedOn('2027-01-06')).toEqual({
      closed: false,
      reason: null,
    });
  });

  describe('Jewish holidays', () => {
    it('passes ten years from this year and the minor-holidays flag to Hebcal', async () => {
      const calls: unknown[][] = [];
      t.hebcal.fetchHolidays = async (...args) => {
        calls.push(args);
        return [
          { title: 'Yom Kippur', date: '2027-10-11', hebrew: 'יום כיפור' },
        ];
      };
      const res = await t
        .http()
        .get('/v1/closures/holidays?includeMinor=true')
        .set(bearer(owner))
        .expect(200);
      expect(res.body).toEqual([
        { title: 'Yom Kippur', date: '2027-10-11', hebrew: 'יום כיפור' },
      ]);
      await t
        .http()
        .get('/v1/closures/holidays')
        .set(bearer(owner))
        .expect(200);
      expect(calls).toEqual([
        [new Date().getUTCFullYear(), 10, true],
        [new Date().getUTCFullYear(), 10, false],
      ]);
      await t
        .http()
        .get('/v1/closures/holidays?includeMinor=maybe')
        .set(bearer(owner))
        .expect(400);
    });

    it('reports a Hebcal outage as 502 instead of failing the request', async () => {
      t.hebcal.fetchHolidays = async () => {
        throw domainError(
          502,
          'hebcal_unavailable',
          'שירות החגים אינו זמין כרגע.',
        );
      };
      expect(
        (
          await t
            .http()
            .get('/v1/closures/holidays')
            .set(bearer(owner))
            .expect(502)
        ).body.code,
      ).toBe('hebcal_unavailable');
    });
  });

  it('lets every member read and only admins write', async () => {
    const artist = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    const row = (await add({ date: '2027-06-10' }).expect(201)).body;
    await t.http().get('/v1/closures').set(bearer(artist)).expect(200);
    await t.http().get('/v1/closures/holidays').set(bearer(artist)).expect(200);
    await add({ date: '2027-06-11' }, artist).expect(403);
    await t
      .http()
      .patch(`/v1/closures/${row.id}`)
      .set(bearer(artist))
      .send({ reason: 'x' })
      .expect(403);
    await t
      .http()
      .delete(`/v1/closures/${row.id}`)
      .set(bearer(artist))
      .expect(403);
  });
});
