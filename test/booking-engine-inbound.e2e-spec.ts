import { createHmac } from 'node:crypto';
import { BotTurnScheduler } from '../src/domain/conversations/turns/registry.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { EngineTurnTrigger } from '../src/flows/booking-engine/inbound/engine-trigger.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { openAllWeek } from './helpers/dates.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
const PHONE = '972501234567';
let seq = 0;
const inboundText = (body: string) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      changes: [
        {
          field: 'messages',
          value: {
            contacts: [{ profile: { name: 'Jane' }, wa_id: PHONE }],
            messages: [{ from: PHONE, id: `wamid.engine.${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } }],
          },
        },
      ],
    },
  ],
});

/** Customer messages through the webhook to the new engine: free sends, supervised drafts, staff silences it. */
describe('Booking engine inbound (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ botLevel: 'free', botScheduleMode: 'always_on' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const post = async (text: string) => {
    const raw = JSON.stringify(inboundText(text));
    const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await t.http().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw).expect(200);
    return t.prisma.conversation.findFirstOrThrow();
  };
  /** Runs the waiting turn now, to its very end: a turn still writing would collide with the next test's TRUNCATE. */
  const flush = async (conversationId: string) => {
    const scheduler = t.app.get(BotTurnScheduler);
    expect(scheduler.has(conversationId)).toBe(true);
    scheduler.cancel(conversationId);
    await t.app.get(EngineTurnTrigger).runNow(conversationId);
  };
  const read = (r: object) => t.models.interpretations.push({ ...NOT_UNDERSTOOD, confidence: 'high', ...r });

  it('at level free the engine answers', async () => {
    read({ intent: 'book', kind: 'consultation' });
    t.models.phrasings.push('בשמחה! מתי נוח לך?');
    const conv = await post('היי, רוצה ייעוץ');
    await flush(conv.id);
    expect(t.whatsapp.sentText).toEqual(['ברוך הבא לINKMIND קעקועים', 'בשמחה! מתי נוח לך?'].map((body) => ({ to: `+${PHONE}`, body })));
    expect(await t.prisma.botTurn.findFirstOrThrow()).toMatchObject({ outcome: 'sent', replyText: 'ברוך הבא לINKMIND קעקועים\n\nבשמחה! מתי נוח לך?' });
    expect(await t.prisma.bookingRequest.count()).toBe(1);
  });

  describe('BC-103: where the customer came from', () => {
    const source = async () => (await t.prisma.customer.findFirstOrThrow()).source;

    it('keeps what the customer says in the conversation, read by the interpreter', async () => {
      read({ intent: 'book', kind: 'consultation', source: 'referral' });
      t.models.phrasings.push('בשמחה! מתי נוח לך?');
      const conv = await post('היי, חברה שלי עשתה אצלכם והייתה מרוצה, רוצה ייעוץ');
      expect(await source()).toBe('unknown');
      await flush(conv.id);
      expect(await source()).toBe('referral');
    });

    it('does not replace a source that is already known', async () => {
      read({ intent: 'book', kind: 'consultation', source: 'referral' });
      t.models.phrasings.push('בשמחה! מתי נוח לך?');
      // The opening words of the tracked link for Instagram.
      const conv = await post('היי, הגעתי מהאינסטגרם');
      expect(await source()).toBe('instagram');
      await flush(conv.id);
      expect(await source()).toBe('instagram');
    });

    it('reads the words of the first message only: a later mention is not where they came from', async () => {
      read({ intent: 'greeting' });
      t.models.phrasings.push('היי! איך אפשר לעזור?');
      const conv = await post('היי');
      await flush(conv.id);
      read({ intent: 'question', question: 'יש אינסטגרם' });
      t.models.phrasings.push('בטח, אשלח לך.');
      await post('יש לכם אינסטגרם?');
      await flush(conv.id);
      expect(await source()).toBe('unknown');
    });
  });

  it('at level supervised the reply waits as a draft for staff', async () => {
    await t.app.get(SettingsService).update({ botLevel: 'supervised' });
    read({ intent: 'book', kind: 'consultation' });
    t.models.phrasings.push('בשמחה! מתי נוח לך?');
    const conv = await post('היי, רוצה ייעוץ');
    await flush(conv.id);
    expect(t.whatsapp.sentText).toEqual([]);
    expect(await t.prisma.botTurn.findFirstOrThrow()).toMatchObject({ outcome: null, replyText: 'ברוך הבא לINKMIND קעקועים\n\nבשמחה! מתי נוח לך?' });
  });

  it('does not answer a conversation staff control', async () => {
    const first = await post('היי');
    await t.prisma.conversation.update({ where: { id: first.id }, data: { control: 'staff' } });
    await flush(first.id);
    expect(await t.prisma.botTurn.count()).toBe(0);
    expect(t.whatsapp.sentText).toEqual([]);
  });

  it('staff send a supervised draft edited, and the change is kept; a settled draft cannot be sent again', async () => {
    await t.app.get(SettingsService).update({ botLevel: 'supervised' });
    read({ intent: 'book', kind: 'consultation' });
    t.models.phrasings.push('בשמחה! מתי נוח לך?');
    const conv = await post('היי, רוצה ייעוץ');
    await flush(conv.id);

    const { body } = await t.http().get(`/v1/conversations/${conv.id}/bot-draft`).set(bearer(owner)).expect(200);
    expect(body.draft).toMatchObject({ text: 'ברוך הבא לINKMIND קעקועים\n\nבשמחה! מתי נוח לך?' });
    await t.http().post(`/v1/conversations/${conv.id}/bot-draft/${body.draft.turnId}/send`).set(bearer(owner)).send({ text: 'היי! מתי נוח לך להגיע?' }).expect(201);
    expect(t.whatsapp.sentText.map((m) => m.body)).toEqual(['היי! מתי נוח לך להגיע?']);
    expect(await t.prisma.botTurn.findUniqueOrThrow({ where: { id: body.draft.turnId } })).toMatchObject({
      outcome: 'draft_edited',
      replyText: 'ברוך הבא לINKMIND קעקועים\n\nבשמחה! מתי נוח לך?',
      staffText: 'היי! מתי נוח לך להגיע?',
    });
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('bot');
    await t.http().post(`/v1/conversations/${conv.id}/bot-draft/${body.draft.turnId}/discard`).set(bearer(owner)).expect(409);
    expect((await t.http().get(`/v1/conversations/${conv.id}/bot-draft`).set(bearer(owner)).expect(200)).body).toEqual({ draft: null });
  });
});
