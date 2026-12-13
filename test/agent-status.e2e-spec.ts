import { SettingsService } from '../src/domain/settings/settings.service.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Agent status (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    t.models.reset();
  });
  afterAll(() => t.close());

  describe('GET /settings/ai/active-policies', () => {
    it('needs a session', async () => {
      await t.http().get('/v1/settings/ai/active-policies').expect(401);
    });

    it('summarises the policies the bot follows now, with the custom rules counted by non-empty line', async () => {
      await t.app.get(SettingsService).update({
        studioName: 'Inkmind',
        healthDeclarationFormUrl: 'https://forms.example/health',
        cancellationCutoffHours: 24,
        depositRequired: true,
        depositAmount: 200,
        paymentInstructions: 'ביט 050',
        googleReviewLink: 'https://g.page/r/x',
        aiSystemInstructions: 'לא לתת הנחות\n\n  תמיד להציע סקיצה  \n',
      });
      const { body } = await t
        .http()
        .get('/v1/settings/ai/active-policies')
        .set(bearer(owner))
        .expect(200);
      expect(body).toMatchObject({
        studioName: 'Inkmind',
        healthDeclaration: {
          formUrl: 'https://forms.example/health',
          isConfigured: true,
        },
        cancellation: { cutoffHours: 24 },
        deposit: {
          required: true,
          defaultAmount: 200,
          hasInstructions: true,
          paymentInstructions: 'ביט 050',
        },
        reviewLink: 'https://g.page/r/x',
        ironRules: { count: 2 },
      });
      expect(body.cancellation.summaryText).toContain('24 שעות');
    });

    it('reports an unconfigured health form and no rules on a fresh studio', async () => {
      const { body } = await t
        .http()
        .get('/v1/settings/ai/active-policies')
        .set(bearer(owner))
        .expect(200);
      expect(body.healthDeclaration.isConfigured).toBe(false);
      expect(body.ironRules).toEqual({ count: 0, customInstructions: null });
    });
  });

  describe('POST /settings/ai/test-connection', () => {
    const test = (as: SessionBody, body: object) =>
      t
        .http()
        .post('/v1/settings/ai/test-connection')
        .set(bearer(as))
        .send(body);

    it('returns what the model answered, using the temperature on screen', async () => {
      t.models.script({ text: ' תקין \n' });
      const { body } = await test(owner, {
        temperature: 0.7,
        maxTokens: null,
      }).expect(200);
      expect(body).toEqual({ sample: 'תקין' });
      // The Claude 5 family takes no temperature (generation-params.ts), so none is sent.
      expect(t.models.calls[0]?.temperature).toBeUndefined();
      expect(JSON.stringify(t.models.calls[0]?.prompt)).toContain(
        'ענה במילה אחת בלבד: תקין',
      );
    });

    it('says why when the model is unreachable', async () => {
      t.models.script({ text: 'x' });
      t.models.failWith = new Error('401 invalid x-api-key');
      const res = await test(owner, { temperature: 0.4 }).expect(502);
      expect(res.body.code).toBe('ai_connection_failed');
      expect(JSON.stringify(res.body)).toContain(
        'בדיקת החיבור נכשלה: 401 invalid x-api-key',
      );
    });

    it('is for admins, and validates the temperature', async () => {
      const artist = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      await test(artist, { temperature: 0.4 }).expect(403);
      await test(owner, { temperature: 3 }).expect(400);
    });
  });
});
