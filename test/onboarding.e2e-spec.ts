import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Onboarding (e2e)', () => {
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

  const call = (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ) => t.http()[method](`/v1${path}`).set(bearer(owner)).send(body);

  it('lists what is missing in wizard order, and completes once everything is filled', async () => {
    // Bootstrap already collected the owner's phone, so step 2 is done.
    expect(
      (await call('get', '/onboarding/gaps').expect(200)).body.map(
        (g: { step: number }) => g.step,
      ),
    ).toEqual([1, 3, 4]);
    const early = await call('post', '/onboarding/complete').expect(409);
    expect(early.body).toMatchObject({ code: 'onboarding_incomplete' });
    expect(early.body.detail).toContain('שם הסטודיו');

    await call('patch', '/settings/studio', { studioName: 'INKMIND' }).expect(
      200,
    );
    expect(
      (await call('get', '/onboarding/gaps').expect(200)).body.map(
        (g: { step: number }) => g.step,
      ),
    ).toEqual([3, 4]);
    await call('patch', `/staff/${owner.staff.id}`, {
      portfolioUrl: 'instagram.com/inkmind',
      workHours: [{ dayOfWeek: 1, startTime: '10:00', endTime: '18:00' }],
    }).expect(200);
    expect((await call('get', '/onboarding/gaps').expect(200)).body).toEqual(
      [],
    );

    await call('post', '/onboarding/complete').expect(204);
    expect(
      (await call('get', '/settings/studio').expect(200)).body
        .onboardingCompleted,
    ).toBe(true);
  });

  describe('setup checklist', () => {
    it('starts empty, remembers dismissed items and the card, and ignores unknown items', async () => {
      expect(
        (await call('get', '/onboarding/checklist').expect(200)).body,
      ).toEqual({ items: {}, cardDismissed: false });
      const one = await call(
        'post',
        '/onboarding/checklist/items/whatsapp/dismiss',
      ).expect(200);
      expect(one.body).toEqual({
        items: { whatsapp: { dismissed: true } },
        cardDismissed: false,
      });
      const card = await call('post', '/onboarding/checklist/dismiss').expect(
        200,
      );
      expect(card.body).toEqual({
        items: { whatsapp: { dismissed: true } },
        cardDismissed: true,
      });
      expect(
        (
          await call(
            'post',
            '/onboarding/checklist/items/not-a-thing/dismiss',
          ).expect(400)
        ).body.code,
      ).toBe('validation_failed');
    });

    it('keeps both dismissals when they arrive at the same moment', async () => {
      await Promise.all(
        ['whatsapp', 'team', 'faq', 'closures'].map((id) =>
          call('post', `/onboarding/checklist/items/${id}/dismiss`).expect(200),
        ),
      );
      const { items } = (await call('get', '/onboarding/checklist').expect(200))
        .body;
      expect(Object.keys(items).sort()).toEqual([
        'closures',
        'faq',
        'team',
        'whatsapp',
      ]);
    });

    it('reads damaged stored data as an empty checklist instead of failing', async () => {
      await call('get', '/settings/studio');
      await t.prisma.settings.updateMany({
        data: {
          setupChecklist: {
            items: { whatsapp: 'yes', bogus: { dismissed: true } },
            cardDismissed: 'sure',
          },
        },
      });
      expect(
        (await call('get', '/onboarding/checklist').expect(200)).body,
      ).toEqual({ items: {}, cardDismissed: false });
    });
  });
});
