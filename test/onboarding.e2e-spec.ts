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
    // Bootstrap already collected the owner's name and phone, so steps 1 and 2 are done; the studio is named already.
    expect(
      (await call('get', '/onboarding/gaps').expect(200)).body.map(
        (g: { step: number }) => g.step,
      ),
    ).toEqual([3, 4]);
    const early = await call('post', '/onboarding/complete').expect(409);
    expect(early.body).toMatchObject({ code: 'onboarding_incomplete' });
    expect(early.body.detail).toContain('תיק עבודות');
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

  describe('setup steps', () => {
    type Step = {
      id: string;
      stage: number;
      done: boolean;
      dismissed: boolean;
    };
    const setup = async () =>
      (await call('get', '/onboarding/setup').expect(200)).body as {
        steps: Step[];
        stage: number | null;
        botReady: boolean;
        cardDismissed: boolean;
      };
    const step = (steps: Step[], id: string) => steps.find((s) => s.id === id)!;

    it('starts at stage 1 and reads each step from the settings it points at', async () => {
      const first = await setup();
      expect(first.steps).toHaveLength(12);
      expect(first).toMatchObject({
        stage: 1,
        botReady: false,
        cardDismissed: false,
      });
      expect(step(first.steps, 'payment').done).toBe(false);
      expect(step(first.steps, 'faq').done).toBe(false);

      await call('patch', '/settings/policy', {
        paymentInstructions: 'ביט למספר של הסטודיו',
      }).expect(200);
      await call('post', '/faq', {
        question: 'זה כואב?',
        answer: 'קצת.',
      }).expect(201);
      await call('patch', `/staff/${owner.staff.id}`, {
        portfolioUrl: 'instagram.com/inkmind',
      }).expect(200);
      const after = await setup();
      expect(step(after.steps, 'payment').done).toBe(true);
      expect(step(after.steps, 'faq').done).toBe(true);
      expect(step(after.steps, 'portfolio').done).toBe(true);
    });

    it('skips stage 2 and 3 steps, refuses stage 1, and keeps simultaneous skips', async () => {
      const refused = await call(
        'post',
        '/onboarding/setup/steps/whatsapp/skip',
      ).expect(400);
      expect(refused.body.code).toBe('setup_step_required');
      await Promise.all(
        ['team', 'faq', 'closures', 'review_link'].map((id) =>
          call('post', `/onboarding/setup/steps/${id}/skip`).expect(200),
        ),
      );
      const { steps } = await setup();
      expect(
        steps
          .filter((s) => s.dismissed)
          .map((s) => s.id)
          .sort(),
        // BC-176: the review link is set from the start, so there is nothing to skip.
      ).toEqual(['closures', 'faq', 'team']);
      expect(
        (
          await call('post', '/onboarding/setup/steps/not-a-thing/skip').expect(
            400,
          )
        ).body.code,
      ).toBe('validation_failed');
    });

    it('can be hidden only once the bot is ready', async () => {
      expect(
        (await call('post', '/onboarding/setup/hide').expect(409)).body.code,
      ).toBe('setup_not_ready');
    });

    it('reads damaged or old stored data without failing', async () => {
      await call('get', '/settings/studio');
      await t.prisma.settings.updateMany({
        data: {
          setupChecklist: {
            items: {
              whatsapp: 'yes',
              bogus: { dismissed: true },
              links_bio: { dismissed: true },
            },
            cardDismissed: 'sure',
          },
        },
      });
      const view = await setup();
      expect(view.cardDismissed).toBe(false);
      expect(view.steps.filter((s) => s.dismissed).map((s) => s.id)).toEqual(
        view.steps.find((s) => s.id === 'portfolio')!.done ? [] : ['portfolio'],
      );
    });
  });
});
