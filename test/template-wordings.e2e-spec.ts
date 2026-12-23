import { createHmac } from 'node:crypto';
import { CustomerMessenger } from '../src/domain/whatsapp/customer-messenger.service.js';
import { LifecycleService } from '../src/flows/lifecycle/lifecycle.service.js';
import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import type { MetaMessageTemplate } from '../src/integrations/whatsapp/whatsapp.types.js';
import { makeConversation, makeCustomer } from './helpers/factories.js';
import { addMember, bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
const ORIGINAL = 'היי {{1}} ✨\nהמועד שלך ביום {{2}} בשעה {{3}} עדיין שמור לך, והשריון יפוג בעוד {{4}} שעות.\nאפשר לענות כאן ונמשיך 🖤';
const WORDING = 'שלום {name}, רק מזכיר שהשעה {time} ביום {day} עדיין שמורה לך אצלי. אפשר לענות כאן ונמשיך מאיפה שעצרנו';
const SHORTER = 'שלום {name}, המועד שלך עדיין שמור. אפשר לענות כאן ונמשיך מאיפה שעצרנו';

interface WordingBody {
  id: string;
  state: string;
  inUse: boolean;
  reason: string | null;
  body: string;
}
interface LanguageBody {
  language: string;
  original: { body: string; approved: boolean } | null;
  sent: string;
  wordings: WordingBody[];
}

/** BC-101: staff write a new wording of a template in the app, Meta reviews it, and it replaces the wording in use only once approved. */
describe('Template wordings (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    const original: MetaMessageTemplate = { id: '1', name: 'hold_reminder', language: 'he', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: ORIGINAL }] };
    t.whatsapp.onMeta = [original];
  });
  afterAll(() => t.close());

  const submit = (body: object = {}, as = owner) =>
    t
      .http()
      .post('/v1/whatsapp/template-wordings')
      .set(bearer(as))
      .send({ templateKey: 'hold_reminder', language: 'he', body: WORDING, ...body });
  const use = (wordingId: string | null, as = owner, templateKey = 'hold_reminder') =>
    t.http().put('/v1/whatsapp/template-wordings/in-use').set(bearer(as)).send({ templateKey, language: 'he', wordingId });
  const withdraw = (id: string, as = owner) => t.http().delete(`/v1/whatsapp/template-wordings/${id}`).set(bearer(as));
  const page = async (key = 'hold_reminder', language = 'he', as = owner): Promise<LanguageBody> => {
    const res = await t.http().get('/v1/whatsapp/template-wordings').set(bearer(as)).expect(200);
    const template = (res.body.templates as { key: string; languages: LanguageBody[] }[]).find((x) => x.key === key)!;
    return template.languages.find((l) => l.language === language)!;
  };
  const row = (id: string) => t.prisma.templateWording.findUniqueOrThrow({ where: { id } });
  const webhook = async (value: Record<string, unknown>, field = 'message_template_status_update') => {
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'WABA_TEST', changes: [{ field, value }] }] });
    const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await t.http().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw).expect(200);
  };
  /** Meta's decision on a wording: its list changes, and the webhook says so. */
  const decide = async (id: string, event: string, extra: { category?: string; reason?: string } = {}) => {
    const { metaName, metaId, language } = await row(id);
    const status = event === 'REINSTATED' ? 'APPROVED' : event;
    t.whatsapp.onMeta = t.whatsapp.onMeta.map((m) => (m.name === metaName ? { ...m, status, category: extra.category ?? m.category } : m));
    await webhook({ event, message_template_id: Number(metaId?.replace(/\D/g, '')), message_template_name: metaName, message_template_language: language, reason: extra.reason ?? 'NONE' });
  };
  const approved = async (body: object = {}) => {
    const id = (await submit(body).expect(201)).body.id as string;
    await decide(id, 'APPROVED');
    return id;
  };
  const conversation = async () => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    return { customer, conversation: await makeConversation(t, customer.id) };
  };
  const sendFromChat = (conversationId: string, extra: object = {}) =>
    t
      .http()
      .post(`/v1/conversations/${conversationId}/template`)
      .set(bearer(owner))
      .send({ templateName: 'hold_reminder', parameters: ['דנה', 'חמישי 24.12', '10:00', '36'], renderedBody: 'הנוסח המקורי', ...extra });

  describe('the page of a template', () => {
    it('lists every template with its variables and the original Meta holds, in the names staff write', async () => {
      const res = await t.http().get('/v1/whatsapp/template-wordings').set(bearer(owner)).expect(200);
      expect(res.body.canSubmit).toBe(true);
      expect(res.body.templates).toHaveLength(16);
      const hold = res.body.templates.find((x: { key: string }) => x.key === 'hold_reminder');
      expect(hold).toMatchObject({ label: 'תזכורת לשריון', step: 3 });
      expect(hold.variables.map((v: { key: string }) => v.key)).toEqual(['name', 'day', 'time', 'hoursLeft']);
      expect(hold.languages).toEqual([
        {
          language: 'he',
          original: { body: 'היי {name} ✨\nהמועד שלך ביום {day} בשעה {time} עדיין שמור לך, והשריון יפוג בעוד {hoursLeft} שעות.\nאפשר לענות כאן ונמשיך 🖤', approved: true },
          sent: 'original',
          wordings: [],
        },
        { language: 'en', original: null, sent: 'none', wordings: [] },
      ]);
      expect(res.body.templates.find((x: { key: string }) => x.key === 'general_update')).toMatchObject({ step: null });
    });

    it('is readable by every member, and says when this account cannot send a wording', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      t.whatsapp.manages = false;
      const res = await t.http().get('/v1/whatsapp/template-wordings').set(bearer(artist)).expect(200);
      expect(res.body.canSubmit).toBe(false);
      await submit().expect(409).expect((r) => expect(r.body.code).toBe('whatsapp_not_configured'));
    });

    it('says so when Meta cannot be read, and does not show a list that may be wrong', async () => {
      t.whatsapp.failListWith = new Error('timeout');
      const res = await t.http().get('/v1/whatsapp/template-wordings').set(bearer(owner)).expect(502);
      expect(res.body.code).toBe('whatsapp_connection_failed');
    });
  });

  describe('sending a wording to Meta', () => {
    it('sends it as a service template of its own, with the variables numbered and an example for each', async () => {
      const res = await submit().expect(201);
      expect(res.body).toMatchObject({ templateKey: 'hold_reminder', language: 'he', body: WORDING, state: 'waiting', inUse: false, reason: null, submittedByName: owner.staff.name });
      expect(t.whatsapp.createdTemplates).toEqual([
        {
          name: expect.stringMatching(/^hold_reminder_w[0-9a-f]{8}$/),
          language: 'he',
          category: 'UTILITY',
          text: 'שלום {{1}}, רק מזכיר שהשעה {{2}} ביום {{3}} עדיין שמורה לך אצלי. אפשר לענות כאן ונמשיך מאיפה שעצרנו',
          examples: ['דנה', '10:00', 'חמישי 24.12'],
        },
      ]);
      expect(await row(res.body.id)).toMatchObject({ metaName: t.whatsapp.createdTemplates[0]!.name, metaId: expect.stringMatching(/^TPL\d+$/), variables: ['name', 'time', 'day'], submittedById: owner.staff.id });
    });

    it('customers keep getting the wording they got while Meta reviews the new one', async () => {
      await submit().expect(201);
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ state: 'waiting', inUse: false }] });
      const { conversation: c } = await conversation();
      const sent = await sendFromChat(c.id).expect(201);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'hold_reminder' }]);
      expect(sent.body.body).toBe('הנוסח המקורי');
    });

    it('refuses a wording Meta would refuse by machine, with the rule, before anything is sent', async () => {
      const cases: [string, string][] = [
        ['{name} שלום, המועד שלך עדיין שמור לך', 'שמתחיל במשתנה'],
        ['שלום {name}, המחיר {price} שקלים בלבד היום', 'המשתנה {price} לא קיים בתבנית הזאת.'],
        ['   ', 'הנוסח ריק.'],
      ];
      for (const [body, message] of cases) {
        const res = await submit({ body }).expect(400);
        expect(res.body.code).toBe('template_wording_invalid');
        expect(res.body.detail ?? res.body.message).toContain(message);
      }
      await submit({ templateKey: 'no_such_template' }).expect(404).expect((r) => expect(r.body.code).toBe('template_not_found'));
      await submit({ language: 'fr' }).expect(400);
      expect(t.whatsapp.createdTemplates).toEqual([]);
      expect(await t.prisma.templateWording.count()).toBe(0);
    });

    it('one wording of a template and language waits at a time; the other language is its own', async () => {
      await submit().expect(201);
      await submit({ body: SHORTER }).expect(409).expect((r) => expect(r.body.code).toBe('template_wording_waiting'));
      await submit({ language: 'en', body: 'Hi {name}, your time on {day} at {time} is still saved for you. Reply here to continue' }).expect(201);
      await submit({ templateKey: 'booking_nudge', body: SHORTER }).expect(201);
      expect(t.whatsapp.createdTemplates.map((c) => c.language)).toEqual(['he', 'en', 'he']);
      expect(t.whatsapp.createdTemplates[1]!.examples).toEqual(['Dana', 'Thursday 24.12', '10:00']);
    });

    it("gives Meta's own words when it refuses the template, and keeps nothing of it", async () => {
      t.whatsapp.failCreateWith = new WhatsAppApiError('Invalid parameter', 100, 'x', 400, 'יש כבר תוכן בשפה הזאת');
      const res = await submit().expect(502);
      expect(res.body.code).toBe('template_submit_failed');
      expect(res.body.detail ?? res.body.message).toBe('מטא לא קיבלה את הנוסח: יש כבר תוכן בשפה הזאת');
      expect(await t.prisma.templateWording.count()).toBe(0);
      t.whatsapp.failCreateWith = null;
      await submit().expect(201);
    });

    it('only an owner or an admin sends, chooses and withdraws wordings', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      const admin = await addMember(t, owner, { name: 'נועה', email: 'noa@studio.test', role: 'admin' });
      await submit({}, artist).expect(403);
      const id = (await submit({}, admin).expect(201)).body.id as string;
      await use(null, artist).expect(403);
      await withdraw(id, artist).expect(403);
      await t.http().post('/v1/whatsapp/template-wordings').send({}).expect(401);
      await withdraw(id, admin).expect(204);
    });
  });

  describe("Meta's answer", () => {
    it('an approved wording goes into use by itself, staff are told, and every send of the template uses it', async () => {
      const id = (await submit().expect(201)).body.id as string;
      await decide(id, 'APPROVED');
      const { metaName } = await row(id);
      expect(await row(id)).toMatchObject({ metaStatus: 'APPROVED', inUse: true, decidedAt: expect.any(Date) });
      expect(await page()).toMatchObject({ sent: 'wording', wordings: [{ id, state: 'approved', inUse: true }] });
      expect(await t.prisma.notification.findFirstOrThrow()).toMatchObject({
        title: 'מטא אישרה נוסח חדש',
        message: 'הנוסח החדש של "תזכורת לשריון" אושר, ומעכשיו הוא נשלח ללקוחות.',
        link: '/settings/customer-bot/templates/hold_reminder',
      });

      // Staff pick the template by its name; it goes out in the wording, with the values where the wording has them.
      const { conversation: c, customer } = await conversation();
      const fromChat = await sendFromChat(c.id).expect(201);
      const read = 'שלום דנה, רק מזכיר שהשעה 10:00 ביום חמישי 24.12 עדיין שמורה לך אצלי. אפשר לענות כאן ונמשיך מאיפה שעצרנו';
      expect(fromChat.body.body).toBe(read);
      // The bot sends through the same door.
      await t.app.get(CustomerMessenger).sendTemplate({ ...c, customer }, { name: 'hold_reminder', params: ['דנה', 'חמישי 24.12', '10:00', '36'] }, 'הנוסח המקורי', { senderType: 'ai_bot' });
      const values = [{ type: 'text', text: 'דנה' }, { type: 'text', text: '10:00' }, { type: 'text', text: 'חמישי 24.12' }];
      expect(t.whatsapp.sentTemplates).toMatchObject([
        { templateName: metaName, languageCode: 'he', components: [{ type: 'body', parameters: values }] },
        { templateName: metaName, languageCode: 'he', components: [{ type: 'body', parameters: values }] },
      ]);
      expect((await t.prisma.message.findMany({ orderBy: { createdAt: 'asc' } })).map((m) => m.body)).toEqual([read, read]);

      // English has no wording of its own, so it still goes out as the original.
      await sendFromChat(c.id, { languageCode: 'en' }).expect(201);
      expect(t.whatsapp.sentTemplates[2]).toMatchObject({ templateName: 'hold_reminder', languageCode: 'en' });
    });

    it('the chat lists the wording in use in place of the original, under the same name and step', async () => {
      const id = await approved();
      const { metaName } = await row(id);
      t.whatsapp.templates = t.whatsapp.onMeta.filter((m) => m.status === 'APPROVED');
      const res = await t.http().get('/v1/whatsapp/templates').set(bearer(owner)).expect(200);
      expect(res.body.templates).toHaveLength(1);
      expect(res.body.templates[0]).toMatchObject({
        name: metaName,
        key: 'hold_reminder',
        custom: true,
        displayName: 'תזכורת לשריון',
        step: 3,
        params: [{ index: 1, label: 'שם הלקוח/ה' }, { index: 2, label: 'שעה' }, { index: 3, label: 'יום ותאריך' }],
      });
      expect(res.body.catalog.find((c: { name: string }) => c.name === 'hold_reminder').approvedLanguages).toEqual(['he']);

      // Sent by the name the list gave: the same wording, the values already in its order.
      const { conversation: c } = await conversation();
      await sendFromChat(c.id, { templateName: metaName, parameters: ['דנה', '10:00', 'חמישי 24.12'] }).expect(201);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: metaName, components: [{ parameters: [{ text: 'דנה' }, { text: '10:00' }, { text: 'חמישי 24.12' }] }] }]);

      await use(null).expect(204);
      const back = await t.http().get('/v1/whatsapp/templates').set(bearer(owner)).expect(200);
      expect(back.body.templates).toMatchObject([{ name: 'hold_reminder', key: 'hold_reminder', custom: false }]);
    });

    it('a refused wording changes nothing for customers, says why, and leaves room for another try', async () => {
      const id = (await submit().expect(201)).body.id as string;
      await decide(id, 'REJECTED', { reason: 'PROMOTIONAL' });
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ id, state: 'rejected', inUse: false, reason: 'התוכן נראה שיווקי' }] });
      expect((await t.prisma.notification.findFirstOrThrow()).message).toBe('הנוסח החדש של "תזכורת לשריון" לא אושר: התוכן נראה שיווקי. הנוסח הקודם ממשיך להישלח.');
      await submit({ body: SHORTER }).expect(201);
    });

    it('a wording Meta files as marketing is never sent, whether Meta says so at once or later', async () => {
      t.whatsapp.createAnswer = { status: 'APPROVED', category: 'MARKETING' };
      const atOnce = (await submit().expect(201)).body as WordingBody;
      expect(atOnce).toMatchObject({ state: 'marketing', inUse: false });
      await use(atOnce.id).expect(409).expect((r) => expect(r.body.code).toBe('template_wording_not_approved'));
      expect((await t.prisma.notification.findFirstOrThrow()).title).toBe('מטא סיווגה נוסח חדש כשיווקי');

      t.whatsapp.createAnswer = { status: 'PENDING', category: 'UTILITY' };
      const later = await approved({ body: SHORTER });
      expect(await row(later)).toMatchObject({ inUse: true });
      const { metaName, metaId } = await row(later);
      await webhook({ message_template_id: Number(metaId!.replace(/\D/g, '')), message_template_name: metaName, message_template_language: 'he', previous_category: 'UTILITY', new_category: 'MARKETING' }, 'template_category_update');
      expect(await row(later)).toMatchObject({ category: 'MARKETING', inUse: false });
      expect(await page()).toMatchObject({ sent: 'original' });
      const { conversation: c } = await conversation();
      await sendFromChat(c.id).expect(201);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'hold_reminder' }]);
    });

    it('a newer approved wording takes the place of the one before it, which stays to go back to', async () => {
      const first = await approved();
      const second = await approved({ body: SHORTER });
      expect(await page()).toMatchObject({ wordings: [{ id: second, inUse: true }, { id: first, state: 'approved', inUse: false }] });

      await use(first).expect(204);
      expect(await page()).toMatchObject({ sent: 'wording', wordings: [{ id: second, inUse: false }, { id: first, inUse: true }] });
      await use(null).expect(204);
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ inUse: false }, { inUse: false }] });
      await use(first, owner, 'booking_nudge').expect(404).expect((r) => expect(r.body.code).toBe('template_wording_not_found'));
    });

    it('a wording in use that Meta pauses gives its place back to the original, and returns only when staff choose it', async () => {
      const id = await approved();
      await t.prisma.notification.deleteMany();
      await decide(id, 'PAUSED');
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ id, state: 'stopped', inUse: false }] });
      expect((await t.prisma.notification.findFirstOrThrow()).title).toBe('מטא עצרה נוסח שהיה בשימוש');
      await decide(id, 'REINSTATED');
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ id, state: 'approved', inUse: false }] });
      await use(id).expect(204);
      expect(await page()).toMatchObject({ sent: 'wording' });
    });

    it('a wording that needs a value the send does not have goes out as the original', async () => {
      await approved();
      const { conversation: c } = await conversation();
      await sendFromChat(c.id, { parameters: ['דנה', 'חמישי 24.12', '', '36'] }).expect(201);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'hold_reminder' }]);
    });

    it("an event about a template that is not a wording stays the account's general notice", async () => {
      await webhook({ event: 'PAUSED', message_template_id: 1, message_template_name: 'hold_reminder', message_template_language: 'he', reason: 'NONE' });
      expect((await t.prisma.notification.findFirstOrThrow()).message).toContain('hold_reminder');
      expect(await t.prisma.templateWording.count()).toBe(0);
    });
  });

  describe('when the webhook never arrives', () => {
    const answerOnMeta = (status: string, category = 'UTILITY') => {
      t.whatsapp.onMeta = t.whatsapp.onMeta.map((m) => (m.name.includes('_w') ? { ...m, status, category } : m));
    };

    it('opening the page reads the answer from Meta', async () => {
      const id = (await submit().expect(201)).body.id as string;
      answerOnMeta('APPROVED');
      expect(await page()).toMatchObject({ sent: 'wording', wordings: [{ id, state: 'approved', inUse: true }] });
      expect(await t.prisma.notification.count()).toBe(1);
      // The same answer read again, or told by a late webhook, is not news.
      await page();
      await decide(id, 'APPROVED');
      expect(await t.prisma.notification.count()).toBe(1);
    });

    it('the periodic run reads it too, with the reason of a refusal', async () => {
      const id = (await submit().expect(201)).body.id as string;
      t.whatsapp.onMeta = t.whatsapp.onMeta.map((m) => (m.name.includes('_w') ? { ...m, status: 'REJECTED', rejected_reason: 'INVALID_FORMAT' } : m));
      await t.app.get(LifecycleService).tick(new Date());
      expect(await row(id)).toMatchObject({ metaStatus: 'REJECTED', rejectedReason: 'INVALID_FORMAT', inUse: false });
      expect((await page()).wordings[0]!.reason).toContain('המבנה לא תקין');
    });

    it('a wording deleted on Meta itself stops being sent', async () => {
      const id = await approved();
      t.whatsapp.onMeta = t.whatsapp.onMeta.filter((m) => !m.name.includes('_w'));
      // Meta's list can lag behind a wording sent a moment ago.
      expect(await page()).toMatchObject({ sent: 'wording' });
      await t.prisma.templateWording.update({ where: { id }, data: { submittedAt: new Date(Date.now() - 10 * 60_000) } });
      expect(await page()).toMatchObject({ sent: 'original', wordings: [{ id, state: 'stopped', inUse: false }] });
    });
  });

  describe('withdrawing', () => {
    it('takes a waiting wording back from Meta and makes room for another', async () => {
      const id = (await submit().expect(201)).body.id as string;
      const { metaName, metaId } = await row(id);
      await withdraw(id).expect(204);
      expect(t.whatsapp.deletedTemplates).toEqual([{ id: metaId, name: metaName }]);
      expect(await t.prisma.templateWording.count()).toBe(0);
      await submit().expect(201);
      await withdraw('nope').expect(404).expect((r) => expect(r.body.code).toBe('template_wording_not_found'));
    });

    it('a deleted wording that was in use gives its place back to the original', async () => {
      const id = await approved();
      await withdraw(id).expect(204);
      expect(await page()).toMatchObject({ sent: 'original', wordings: [] });
      const { conversation: c } = await conversation();
      await sendFromChat(c.id).expect(201);
      expect(t.whatsapp.sentTemplates).toMatchObject([{ templateName: 'hold_reminder' }]);
    });

    it('stays when Meta could not be reached, and goes when Meta says it is already gone', async () => {
      const id = (await submit().expect(201)).body.id as string;
      t.whatsapp.failDeleteWith = new Error('timeout');
      await withdraw(id).expect(502).expect((r) => expect(r.body.code).toBe('template_submit_failed'));
      expect(await t.prisma.templateWording.count()).toBe(1);
      t.whatsapp.failDeleteWith = new WhatsAppApiError('Template not found', 100, 'x', 400);
      await withdraw(id).expect(204);
      expect(await t.prisma.templateWording.count()).toBe(0);
    });
  });

  describe('through a connected assistant', () => {
    const token = async (as: SessionBody) => (await t.http().post('/v1/access-tokens').set(bearer(as)).send({ name: 'סוכן', access: 'staff' }).expect(201)).body.token as string;
    const rpc = async (as: string, method: string, params: object = {}) =>
      (await t.http().post('/v1/mcp').set('Accept', 'application/json, text/event-stream').set('Authorization', `Bearer ${as}`).send({ jsonrpc: '2.0', id: 1, method, params }).expect(200)).body.result;
    const call = async (as: string, name: string, args: object = {}) => {
      const result = await rpc(as, 'tools/call', { name, arguments: args });
      return { isError: Boolean(result.isError), body: JSON.parse(result.content[0].text) };
    };

    it("an owner's assistant sends, chooses and withdraws a wording as the owner does in the app", async () => {
      const assistant = await token(owner);
      const sent = await call(assistant, 'submit_template_wording', { templateKey: 'hold_reminder', language: 'he', body: WORDING });
      expect(sent.body).toMatchObject({ state: 'waiting', submittedByName: owner.staff.name });
      const refused = await call(assistant, 'submit_template_wording', { templateKey: 'hold_reminder', language: 'he', body: '{name} שלום לך ולכל המשפחה' });
      expect(refused).toMatchObject({ isError: true, body: { code: 'template_wording_invalid' } });

      await decide(sent.body.id, 'APPROVED');
      const list = await call(assistant, 'list_template_wordings');
      expect(list.body.templates.find((x: { key: string }) => x.key === 'hold_reminder').languages[0]).toMatchObject({ sent: 'wording' });
      await call(assistant, 'use_template_wording', { templateKey: 'hold_reminder', language: 'he', wordingId: null });
      expect(await page()).toMatchObject({ sent: 'original' });
      await call(assistant, 'withdraw_template_wording', { wordingId: sent.body.id });
      expect(await t.prisma.templateWording.count()).toBe(0);
    });

    it('the assistant of a member who is not an admin only reads them', async () => {
      const member = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test', role: 'admin' });
      const assistant = await token(member);
      await t.prisma.staff.update({ where: { id: member.staff.id }, data: { role: 'staff' } });
      const names = ((await rpc(assistant, 'tools/list')).tools as { name: string }[]).map((x) => x.name);
      expect(names).toContain('list_template_wordings');
      expect(names.filter((n) => n.endsWith('_template_wording'))).toEqual([]);
    });
  });
});
