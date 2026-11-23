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
});
