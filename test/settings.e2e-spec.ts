import { SettingsService } from '../src/modules/settings/settings.service.js';
import { DEFAULT_PROJECT_POLICY } from '../src/modules/settings/project-policy/project-policy.rules.js';
import { ProjectPolicyService } from '../src/modules/settings/project-policy/project-policy.service.js';
import { jpegImage, pngImage, svgImage } from './helpers/images.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Settings (e2e)', () => {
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

  const get = (path: string, as = owner) =>
    t.http().get(`/v1/settings/${path}`).set(bearer(as));
  const patch = (path: string, body: object, as = owner) =>
    t.http().patch(`/v1/settings/${path}`).set(bearer(as)).send(body);

  describe('the singleton', () => {
    it('is created with neutral defaults on first read', async () => {
      expect((await get('studio').expect(200)).body).toEqual({
        studioName: '',
        timezone: 'Asia/Jerusalem',
        currency: 'ILS',
        logoUrl: null,
        onboardingCompleted: false,
        locationText: 'שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!',
        piercingReferral: 'דולב בטלפון 055-3063884',
      });
      expect((await get('ai').expect(200)).body).toEqual({
        aiEnabled: false,
        temperature: 0.4,
        systemInstructions: null,
      });
      expect((await get('policy').expect(200)).body).toMatchObject({
        cancellationCutoffHours: 48,
        healthDeclarationValidityMonths: 6,
        depositRequired: false,
        depositAmount: null,
      });
    });

    it('stays one row when the first reads race', async () => {
      await Promise.all([
        get('studio'),
        get('ai'),
        get('policy'),
        get('project-policy'),
      ]);
      expect(await t.prisma.settings.count()).toBe(1);
    });

    it('reads fine when several reads of an existing row happen in the same tick', async () => {
      // Prisma batches `findUnique` calls of one tick into a query with `in`, which a boolean unique column
      // cannot take: a bot turn loads settings in parallel, and its project context used to come back empty.
      const settings = t.app.get(SettingsService);
      await settings.get();
      const rows = await Promise.all([
        settings.get(),
        settings.get(),
        settings.get(),
      ]);
      expect(rows.every((r) => r.singleton)).toBe(true);
    });

    it('lets any member read but only admins write', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa Artist',
        email: 'noa@studio.test',
      });
      await get('studio', artist).expect(200);
      for (const path of ['studio', 'ai', 'policy', 'project-policy']) {
        await patch(path, {}, artist).expect(403);
      }
      await t
        .http()
        .put('/v1/settings/studio/logo')
        .set(bearer(artist))
        .attach('file', pngImage(), 'logo.png')
        .expect(403);
    });
  });

  describe('studio and logo', () => {
    it('renames the studio and validates the name', async () => {
      expect(
        (await patch('studio', { studioName: '  INKMIND  ' }).expect(200)).body
          .studioName,
      ).toBe('INKMIND');
      const bad = await patch('studio', { studioName: 'x' }).expect(400);
      expect(bad.body.errors[0].path).toBe('studioName');
    });

    it('changes the address line and the piercing contact the messages use', async () => {
      const body = (
        await patch('studio', {
          locationText: '  רחוב הרצל 1, שוהם  ',
          piercingReferral: 'נועה בטלפון 050-1112233',
        }).expect(200)
      ).body;
      expect(body).toMatchObject({
        locationText: 'רחוב הרצל 1, שוהם',
        piercingReferral: 'נועה בטלפון 050-1112233',
      });
      await patch('studio', { locationText: ' ' }).expect(400);
    });

    it('stores a logo under a content-hashed key and replaces it without leaving the old file', async () => {
      const first = await t
        .http()
        .put('/v1/settings/studio/logo')
        .set(bearer(owner))
        .attach('file', pngImage(1), 'a.png')
        .expect(200);
      expect(first.body.logoUrl).toMatch(
        /^https:\/\/storage\.test\/logos\/[0-9a-f]{32}\.png/,
      );
      expect(t.storage.objects.size).toBe(1);

      // Same bytes again: same key, nothing duplicated.
      await t
        .http()
        .put('/v1/settings/studio/logo')
        .set(bearer(owner))
        .attach('file', pngImage(1), 'again.png')
        .expect(200);
      expect(t.storage.objects.size).toBe(1);

      await t
        .http()
        .put('/v1/settings/studio/logo')
        .set(bearer(owner))
        .attach('file', jpegImage(), 'b.jpg')
        .expect(200);
      expect(
        [...t.storage.objects.keys()].map((k) => k.split('.').pop()),
      ).toEqual(['jpg']);

      const removed = await t
        .http()
        .delete('/v1/settings/studio/logo')
        .set(bearer(owner))
        .expect(200);
      expect(removed.body.logoUrl).toBeNull();
      expect(t.storage.objects.size).toBe(0);
    });

    it('judges an upload by its bytes, not its name or declared type', async () => {
      const upload = (file: Buffer, name: string, type: string) =>
        t
          .http()
          .put('/v1/settings/studio/logo')
          .set(bearer(owner))
          .attach('file', file, { filename: name, contentType: type });
      expect(
        (
          await upload(
            Buffer.from('plain text'),
            'logo.png',
            'image/png',
          ).expect(415)
        ).body.code,
      ).toBe('unsupported_image');
      expect(
        (await upload(svgImage(), 'logo.svg', 'image/svg+xml').expect(415)).body
          .code,
      ).toBe('unsupported_image');
      expect(
        (
          await upload(
            Buffer.concat([pngImage(), Buffer.alloc(5 * 1024 * 1024)]),
            'big.png',
            'image/png',
          ).expect(413)
        ).body.code,
      ).toBe('file_too_large');
      expect(
        (
          await t
            .http()
            .put('/v1/settings/studio/logo')
            .set(bearer(owner))
            .expect(400)
        ).body.code,
      ).toBe('file_required');
      expect(t.storage.objects.size).toBe(0);
    });
  });

  describe('AI settings', () => {
    it('changes only the fields sent', async () => {
      await patch('ai', {
        temperature: 0.9,
        systemInstructions: '  לא קובעים מתחת לגיל 18.  ',
      }).expect(200);
      const second = await patch('ai', { aiEnabled: false }).expect(200);
      expect(second.body).toEqual({
        aiEnabled: false,
        temperature: 0.9,
        systemInstructions: 'לא קובעים מתחת לגיל 18.',
      });
    });

    it('validates ranges', async () => {
      await patch('ai', { temperature: 3 }).expect(400);
    });

    it('tells the team when the bot is switched, once per real change', async () => {
      await patch('ai', { aiEnabled: true }).expect(200);
      await patch('ai', { aiEnabled: true }).expect(200);
      await patch('ai', { aiEnabled: false }).expect(200);
      const notes = await t.prisma.notification.findMany({
        orderBy: { createdAt: 'asc' },
      });
      expect(notes.map((n) => [n.title, n.type, n.kind])).toEqual([
        ['סוכן ה-AI הופעל', 'info', 'system'],
        ['סוכן ה-AI הושבת', 'warning', 'system'],
      ]);
    });
  });

  describe('studio policy', () => {
    it('requires an amount whenever a deposit is required, however the request is split', async () => {
      expect(
        (await patch('policy', { depositRequired: true }).expect(400)).body
          .code,
      ).toBe('deposit_amount_required');
      await patch('policy', {
        depositRequired: true,
        depositAmount: 200,
      }).expect(200);
      expect(
        (await patch('policy', { depositAmount: 0 }).expect(400)).body.code,
      ).toBe('deposit_amount_required');
      expect(
        (await patch('policy', { depositAmount: null }).expect(400)).body.code,
      ).toBe('deposit_amount_required');
      await patch('policy', {
        depositRequired: false,
        depositAmount: null,
      }).expect(200);
    });

    it('validates links, accepts zero hours for free cancellation, and clears with an empty value', async () => {
      await patch('policy', { reviewLink: 'not a link' }).expect(400);
      const ok = await patch('policy', {
        reviewLink: 'https://g.page/r/abc',
        cancellationCutoffHours: 0,
        paymentInstructions: '  ביט 050-1234567  ',
      }).expect(200);
      expect(ok.body).toMatchObject({
        reviewLink: 'https://g.page/r/abc',
        cancellationCutoffHours: 0,
        paymentInstructions: 'ביט 050-1234567',
      });
      expect(
        (
          await patch('policy', {
            reviewLink: '',
            paymentInstructions: null,
          }).expect(200)
        ).body,
      ).toMatchObject({ reviewLink: null, paymentInstructions: null });
      await patch('policy', { cancellationCutoffHours: -1 }).expect(400);
      await patch('policy', { healthDeclarationValidityMonths: -2 }).expect(
        400,
      );
    });
  });

  describe('health declaration validity', () => {
    it('keeps its three meanings: never expires (-1), renew every appointment (0), or a number of months', async () => {
      expect(
        (await get('policy').expect(200)).body.healthDeclarationValidityMonths,
      ).toBe(6);
      for (const months of [-1, 0, 12]) {
        expect(
          (
            await patch('policy', {
              healthDeclarationValidityMonths: months,
            }).expect(200)
          ).body.healthDeclarationValidityMonths,
        ).toBe(months);
      }
    });
  });

  describe('project policy', () => {
    it('starts with nothing decided', async () => {
      const body = (await get('project-policy').expect(200)).body;
      expect(Object.values(body).every((v) => v === null)).toBe(true);
    });

    it('needs the length of a free touch-up window and keeps other decisions on a partial update', async () => {
      expect(
        (
          await patch('project-policy', {
            touchUpPolicy: 'free_within_days',
          }).expect(400)
        ).body.code,
      ).toBe('touch_up_days_required');
      await patch('project-policy', {
        touchUpPolicy: 'free_within_days',
        touchUpFreeDays: 30,
        healingPeriodDays: 28,
      }).expect(200);
      const after = await patch('project-policy', {
        postProjectFeedback: 'nps_then_review',
      }).expect(200);
      expect(after.body).toMatchObject({
        touchUpPolicy: 'free_within_days',
        touchUpFreeDays: 30,
        healingPeriodDays: 28,
        postProjectFeedback: 'nps_then_review',
      });
      // Clearing the days while the policy still needs them is refused; clearing both is fine.
      await patch('project-policy', { touchUpFreeDays: null }).expect(400);
      const cleared = await patch('project-policy', {
        touchUpPolicy: null,
        touchUpFreeDays: null,
      }).expect(200);
      expect(cleared.body).toMatchObject({
        touchUpPolicy: null,
        touchUpFreeDays: null,
        healingPeriodDays: 28,
      });
    });

    it('stores every decision and reads it back unchanged; undecided resolves to the old behavior (ported from integration/project-policy)', async () => {
      const decided = {
        touchUpPolicy: 'free_within_days',
        touchUpFreeDays: 30,
        depositApplication: 'last_session',
        depositPerSession: 'not_required',
        healingPeriodDays: 28,
        consultationFollowupDays: 2,
        consultationLostAfterDays: 45,
        inquiryLostAfterDays: 10,
        dormantAfterMonths: 18,
        postProjectFeedback: 'nps_then_review',
        easyReviewLink: 'https://easy.co.il/page/1',
      };
      const service = t.app.get(ProjectPolicyService);
      await get('project-policy');
      expect(await service.resolved()).toEqual(DEFAULT_PROJECT_POLICY);

      expect((await patch('project-policy', decided).expect(200)).body).toEqual(
        decided,
      );
      expect((await get('project-policy').expect(200)).body).toEqual(decided);
      expect(await service.resolved()).toMatchObject({
        touchUp: { kind: 'free_within_days', days: 30 },
        depositPerSession: 'not_required',
        inquiryLostAfterDays: 10,
      });
    });

    it('validates ranges and options', async () => {
      await patch('project-policy', { healingPeriodDays: 0 }).expect(400);
      await patch('project-policy', { healingPeriodDays: 366 }).expect(400);
      await patch('project-policy', { dormantAfterMonths: 121 }).expect(400);
      await patch('project-policy', {
        depositApplication: 'middle_session',
      }).expect(400);
      await patch('project-policy', { easyReviewLink: 'nope' }).expect(400);
    });
  });
});
