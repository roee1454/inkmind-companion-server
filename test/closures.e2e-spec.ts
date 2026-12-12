import { domainError } from '../src/platform/common/errors/domain-error.js';
import { ClosuresService } from '../src/domain/closures/closures.service.js';
import type { HebcalHoliday } from '../src/integrations/hebcal/hebcal.parse.js';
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
    const year = new Date().getUTCFullYear() + 1;
    const hday = (
      key: string,
      date: string,
      extra: Partial<HebcalHoliday> = {},
    ): HebcalHoliday => ({
      title: key,
      date,
      hebrew: key,
      key,
      holidayTitle: key,
      name: `חג ${key}`,
      isErev: false,
      isMinor: false,
      ...extra,
    });
    /** Pesach (an evening and two days) and Yom Kippur (one day), in each of the given years. */
    const calendar = (years: number[]): HebcalHoliday[] =>
      years.flatMap((y) => [
        hday('pesach', `${y}-04-10`, { isErev: true }),
        hday('pesach', `${y}-04-11`),
        hday('pesach', `${y}-04-12`),
        hday('yom-kippur', `${y}-10-02`),
        hday('tu-bishvat', `${y}-01-20`, { isMinor: true }),
      ]);
    const serve = (years: number[]) => {
      t.hebcal.fetchHolidays = async () => calendar(years);
    };
    const holidays = async (query = '', as = owner) =>
      (
        await t
          .http()
          .get(`/v1/closures/holidays${query}`)
          .set(bearer(as))
          .expect(200)
      ).body as Array<{
        key: string;
        date: string;
        days: number;
        closed: boolean;
        minor: boolean;
      }>;
    const listed = async () =>
      (await t.http().get('/v1/closures').set(bearer(owner)).expect(200))
        .body as Array<{
        id: string;
        date: string;
        reason: string;
        source: string;
        holidayKey: string | null;
      }>;

    it('asks Hebcal for ten years from this year, minor holidays included', async () => {
      const calls: unknown[][] = [];
      t.hebcal.fetchHolidays = async (...args) => {
        calls.push(args);
        return [];
      };
      await holidays();
      await holidays('?includeMinor=true');
      expect(calls).toEqual([
        [new Date().getUTCFullYear(), 10, true],
        [new Date().getUTCFullYear(), 10, true],
      ]);
      await t
        .http()
        .get('/v1/closures/holidays?includeMinor=maybe')
        .set(bearer(owner))
        .expect(400);
    });

    it('lists each holiday once, whatever the year, minor ones only when asked for', async () => {
      serve([year, year + 1, year + 2]);
      expect(await holidays()).toEqual([
        {
          key: 'pesach',
          title: 'pesach',
          hebrew: 'חג pesach',
          date: `${year}-04-11`,
          days: 2,
          minor: false,
          closed: false,
        },
        {
          key: 'yom-kippur',
          title: 'yom-kippur',
          hebrew: 'חג yom-kippur',
          date: `${year}-10-02`,
          days: 1,
          minor: false,
          closed: false,
        },
      ]);
      expect((await holidays('?includeMinor=true')).map((h) => h.key)).toEqual([
        'tu-bishvat',
        'pesach',
        'yom-kippur',
      ]);
    });

    it('closing a holiday closes every day of it in every year, but not the evening before, and closing it again adds nothing', async () => {
      serve([year, year + 1]);
      const closed = await t
        .http()
        .post('/v1/closures/holidays/pesach')
        .set(bearer(owner))
        .expect(201);
      expect(closed.body).toMatchObject({
        key: 'pesach',
        closed: true,
        days: 2,
        date: `${year}-04-11`,
      });
      await t
        .http()
        .post('/v1/closures/holidays/pesach')
        .set(bearer(owner))
        .expect(201);
      expect(
        (await listed()).map((c) => [c.date, c.reason, c.source, c.holidayKey]),
      ).toEqual(
        [year, year + 1].flatMap((y) =>
          [`${y}-04-11`, `${y}-04-12`].map((d) => [
            d,
            'חג pesach',
            'hebcal',
            'pesach',
          ]),
        ),
      );
      const gate = t.app.get(ClosuresService);
      expect(await gate.isClosedOn(`${year + 1}-04-12`)).toEqual({
        closed: true,
        reason: 'חג pesach',
      });
      expect((await gate.isClosedOn(`${year + 1}-04-10`)).closed).toBe(false);
      expect((await holidays()).find((h) => h.key === 'pesach')?.closed).toBe(
        true,
      );
    });

    it('gives a holiday the studio closes for the years that come into the window later, but not a day deleted by hand', async () => {
      serve([year, year + 1, year + 2]);
      await t
        .http()
        .post('/v1/closures/holidays/yom-kippur')
        .set(bearer(owner))
        .expect(201);
      await t
        .http()
        .post('/v1/closures/holidays/pesach')
        .set(bearer(owner))
        .expect(201);
      const middle = (await listed()).find(
        (c) => c.date === `${year + 1}-04-11`,
      )!;
      await t
        .http()
        .delete(`/v1/closures/${middle.id}`)
        .set(bearer(owner))
        .expect(204);

      serve([year, year + 1, year + 2, year + 3]);
      await holidays();
      const dates = (await listed()).map((c) => c.date);
      expect(dates).toContain(`${year + 3}-10-02`);
      expect(dates).toContain(`${year + 3}-04-12`);
      expect(dates).not.toContain(`${year + 1}-04-11`);
    });

    it('matches closures made before holidays had keys to their holiday by date', async () => {
      serve([year, year + 1]);
      await t
        .http()
        .post('/v1/closures/batch')
        .set(bearer(owner))
        .send({
          items: [
            { date: `${year}-10-02`, reason: 'יום כיפור', source: 'hebcal' },
          ],
        })
        .expect(201);
      expect(
        (await holidays()).find((h) => h.key === 'yom-kippur')?.closed,
      ).toBe(true);
      const rows = await listed();
      expect(rows.map((c) => [c.date, c.reason, c.holidayKey])).toEqual([
        [`${year}-10-02`, 'יום כיפור', 'yom-kippur'],
        [`${year + 1}-10-02`, 'חג yom-kippur', 'yom-kippur'],
      ]);
    });

    it('leaves closures that are not holidays alone, and stops closing a holiday when asked', async () => {
      serve([year, year + 1]);
      await add({ date: `${year}-06-01`, reason: 'חופשה' }).expect(201);
      await t
        .http()
        .post('/v1/closures/holidays/pesach')
        .set(bearer(owner))
        .expect(201);
      await t
        .http()
        .delete('/v1/closures/holidays/pesach')
        .set(bearer(owner))
        .expect(204);
      expect((await listed()).map((c) => c.reason)).toEqual(['חופשה']);
      expect((await holidays()).find((h) => h.key === 'pesach')?.closed).toBe(
        false,
      );
      expect(
        (
          await t
            .http()
            .delete('/v1/closures/holidays/pesach')
            .set(bearer(owner))
            .expect(404)
        ).body.code,
      ).toBe('holiday_not_found');
    });

    it('refuses a holiday Hebcal has not heard of or an id that is not one', async () => {
      serve([year]);
      expect(
        (
          await t
            .http()
            .post('/v1/closures/holidays/purim-2')
            .set(bearer(owner))
            .expect(404)
        ).body.code,
      ).toBe('holiday_not_found');
      await t
        .http()
        .post('/v1/closures/holidays/Not%20A%20Key')
        .set(bearer(owner))
        .expect(400);
      expect(await listed()).toEqual([]);
    });

    it('reports a Hebcal outage as 502 instead of failing the request', async () => {
      t.hebcal.fetchHolidays = async () => {
        throw domainError('hebcal_unavailable', 'שירות החגים אינו זמין כרגע.');
      };
      for (const req of [
        t.http().get('/v1/closures/holidays').set(bearer(owner)),
        t.http().post('/v1/closures/holidays/pesach').set(bearer(owner)),
      ]) {
        expect((await req.expect(502)).body.code).toBe('hebcal_unavailable');
      }
    });

    it('lets every member read the holidays and only admins close or reopen one', async () => {
      serve([year]);
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa2@studio.test',
      });
      await holidays('', artist);
      await t
        .http()
        .post('/v1/closures/holidays/pesach')
        .set(bearer(artist))
        .expect(403);
      await t
        .http()
        .delete('/v1/closures/holidays/pesach')
        .set(bearer(artist))
        .expect(403);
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
