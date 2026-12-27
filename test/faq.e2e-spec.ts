import { readFileSync } from 'node:fs';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('FAQ (e2e)', () => {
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

  const create = (question: string, answer: string, as = owner) =>
    t.http().post('/v1/faq').set(bearer(as)).send({ question, answer });

  it('creates, lists newest first, edits and deletes', async () => {
    const a = (await create('  איפה החניה?  ', 'מאחורי הבניין').expect(201))
      .body;
    expect(a).toMatchObject({
      question: 'איפה החניה?',
      answer: 'מאחורי הבניין',
    });
    await new Promise((r) => setTimeout(r, 5));
    const b = (await create('כמה עולה?', 'תלוי בגודל').expect(201)).body;
    expect(
      (await t.http().get('/v1/faq').set(bearer(owner)).expect(200)).body.map(
        (f: { id: string }) => f.id,
      ),
    ).toEqual([b.id, a.id]);

    const edited = await t
      .http()
      .put(`/v1/faq/${a.id}`)
      .set(bearer(owner))
      .send({ question: 'איפה החניה?', answer: 'חניון ליד הסטודיו' })
      .expect(200);
    expect(edited.body.answer).toBe('חניון ליד הסטודיו');
    await t.http().delete(`/v1/faq/${a.id}`).set(bearer(owner)).expect(204);
    expect(
      (await t.http().get('/v1/faq').set(bearer(owner)).expect(200)).body,
    ).toHaveLength(1);
  });

  it('BC-178: an entry keeps its place when the text is edited, and null removes it', async () => {
    const location = {
      latitude: 32.006199,
      longitude: 34.951401,
      name: 'Ink Mind',
      address: 'הדקל 30',
    };
    const post = (body: object) =>
      t.http().post('/v1/faq').set(bearer(owner)).send(body);
    const text = { question: 'איפה אתם?', answer: 'הדקל 30' };
    const { id } = (await post({ ...text, location }).expect(201)).body;
    const put = (body: object) =>
      t.http().put(`/v1/faq/${id}`).set(bearer(owner)).send(body).expect(200);
    expect((await put({ ...text, answer: 'רחוב הדקל 30' })).body.location).toEqual(location);
    expect((await put({ ...text, location: null })).body.location).toBeNull();
    await post({ ...text, location: { ...location, latitude: 100 } }).expect(400);
  });

  it('answers 404 for a missing entry and 400 for blank text', async () => {
    expect(
      (
        await t
          .http()
          .put('/v1/faq/nope')
          .set(bearer(owner))
          .send({ question: 'q', answer: 'a' })
          .expect(404)
      ).body.code,
    ).toBe('faq_not_found');
    await t.http().delete('/v1/faq/nope').set(bearer(owner)).expect(404);
    const bad = await create('  ', '').expect(400);
    expect(bad.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(
      ['answer', 'question'],
    );
  });

  it('lets every member read and only admins write', async () => {
    const artist = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    const entry = (await create('q', 'a').expect(201)).body;
    await t.http().get('/v1/faq').set(bearer(artist)).expect(200);
    await create('x', 'y', artist).expect(403);
    await t
      .http()
      .put(`/v1/faq/${entry.id}`)
      .set(bearer(artist))
      .send({ question: 'q', answer: 'b' })
      .expect(403);
    await t
      .http()
      .delete(`/v1/faq/${entry.id}`)
      .set(bearer(artist))
      .expect(403);
  });

  // BC-171: the migration that gives every installation the aftercare entries, run again on tables a test filled.
  describe('the entries an installation starts with', () => {
    const sql = (name: string) =>
      readFileSync(`prisma/migrations/${name}/migration.sql`, 'utf8');
    const run = async (name: string) => {
      const statements = sql(name)
        .replace(/^--.*$/gm, '')
        .split(/;\s*$/m)
        .filter((s) => s.trim());
      for (const s of statements) await t.prisma.$executeRawUnsafe(s);
    };
    const seedDrafts = async () => {
      await run('20261213130000_seed_faq_drafts');
      await run('20261216090000_faq_seed_voice');
    };
    const list = async () =>
      (await t.http().get('/v1/faq').set(bearer(owner)).expect(200)).body as {
        question: string;
        answer: string;
      }[];

    it('replaces the invented drafts with the aftercare sheet, the general answer first', async () => {
      await seedDrafts();
      await create('מה הכתובת?', 'רחוב הדקל');
      await run('20261225120000_faq_aftercare_defaults');
      const entries = await list();
      expect(entries).toHaveLength(13);
      const questions = entries.map((f) => f.question);
      expect(questions).toContain('מה הכתובת?');
      expect(questions.filter((q) => q !== 'מה הכתובת?')[0]).toBe(
        'איך מטפלים בקעקוע חדש?',
      );
      for (const draft of ['אשראי', 'מאחר', 'חבר או חברה', 'אחרי שעושים'])
        expect(questions.some((q) => q.includes(draft))).toBe(false);
      expect(JSON.stringify(entries)).not.toContain('כמה שעות');
    });

    it('keeps an aftercare answer the studio wrote and adds nothing that could contradict it', async () => {
      await seedDrafts();
      await t.prisma.faq.updateMany({
        where: { question: 'איך מטפלים בקעקוע אחרי שעושים אותו?' },
        data: { answer: 'לפי הדף שקיבלת.' },
      });
      await run('20261225120000_faq_aftercare_defaults');
      expect((await list()).map((f) => f.answer)).toEqual(['לפי הדף שקיבלת.']);
    });

    it('puts the pin on the address entry, not on an address the studio wrote (BC-178)', async () => {
      const pin = sql('20261225191000_studio_defaults')
        .split(/;\s*$/m)
        .find((s) => s.includes('UPDATE "faq"'))!;
      await run('20261225133500_faq_address_default');
      await t.prisma.$executeRawUnsafe(pin);
      expect(await list()).toMatchObject([
        { location: { latitude: 32.006199, longitude: 34.951401 } },
      ]);
      await t.prisma.faq.deleteMany();
      await create('מה הכתובת של הסטודיו?', 'עברנו דירה.');
      await t.prisma.$executeRawUnsafe(pin);
      expect(await list()).toMatchObject([{ location: null }]);
    });

    it('adds the companion and payment answers once, and leaves the studio\'s own (BC-186)', async () => {
      await create('אפשר לבוא עם מלווה?', 'רק אחד.');
      await run('20261226131000_faq_companion_payment');
      await run('20261226131000_faq_companion_payment');
      expect(await list()).toMatchObject([
        { question: 'אפשר לבוא עם מלווה?', answer: 'רק אחד.' },
        {
          question: 'אפשר לשלם באשראי או בתשלומים?',
          answer: 'כן, בסטודיו אפשר לשלם באשראי או בתשלומים.',
        },
      ]);
    });

    it('adds the studio address once, and leaves an address the studio already has (BC-172)', async () => {
      await run('20261225133500_faq_address_default');
      await run('20261225133500_faq_address_default');
      const [entry, ...rest] = await list();
      expect(rest).toEqual([]);
      expect(entry).toMatchObject({
        question: 'מה הכתובת של הסטודיו?',
        answer: expect.stringContaining('הדקל 30') as string,
      });
      await t.prisma.faq.updateMany({ data: { answer: 'עברנו דירה.' } });
      await run('20261225133500_faq_address_default');
      expect((await list()).map((f) => f.answer)).toEqual(['עברנו דירה.']);
    });
  });
});
