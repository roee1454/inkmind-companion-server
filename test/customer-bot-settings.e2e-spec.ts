import { makeConversation, makeCustomer } from './helpers/factories.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** The "בוט לקוחות" settings of the new engine, and the bot level of one conversation. */
describe('Customer bot settings (e2e)', () => {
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

  it('reads the defaults and changes only what is sent, one text at a time', async () => {
    const { body } = await t.http().get('/v1/settings/customer-bot').set(bearer(owner)).expect(200);
    expect(body).toMatchObject({ botLevel: 'supervised', holdHours: 48, holdReminderHours: [12, 20], depositConsultation: null });
    const updated = await t
      .http()
      .patch('/v1/settings/customer-bot')
      .set(bearer(owner))
      .send({ botLevel: 'free', depositConsultation: 300, holdReminderHours: [20, 6], botTexts: { bookingConfirmed: 'נקבע! נתראה {weekday}' } })
      .expect(200);
    expect(updated.body).toMatchObject({ botLevel: 'free', depositConsultation: 300, holdReminderHours: [6, 20] });
    expect(updated.body.botTexts.bookingConfirmed).toBe('נקבע! נתראה {weekday}');
    expect(updated.body.botTexts.slotConfirmation).toBe(body.botTexts.slotConfirmation);
    // BC-177: these two may be emptied, and then nothing is sent; the others may not.
    const emptied = await t.http().patch('/v1/settings/customer-bot').set(bearer(owner)).send({ botTexts: { arrivalInfo: '', tattooPreparation: '' } }).expect(200);
    expect(emptied.body.botTexts).toMatchObject({ arrivalInfo: '', tattooPreparation: '' });
    await t.http().patch('/v1/settings/customer-bot').set(bearer(owner)).send({ botTexts: { bookingConfirmed: '' } }).expect(400);
  });

  it('refuses a nudge after the abandon, and a reminder after the hold ends', async () => {
    await t.http().patch('/v1/settings/customer-bot').set(bearer(owner)).send({ requestNudgeHours: 80 }).expect(400);
    await t.http().patch('/v1/settings/customer-bot').set(bearer(owner)).send({ holdHours: 12 }).expect(400);
  });

  it('sets and clears one conversation bot level', async () => {
    const conv = await makeConversation(t, (await makeCustomer(t)).id);
    await t.http().put(`/v1/conversations/${conv.id}/bot-level`).set(bearer(owner)).send({ level: 'off' }).expect(200, { level: 'off' });
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).botLevelOverride).toBe('off');
    await t.http().put(`/v1/conversations/${conv.id}/bot-level`).set(bearer(owner)).send({ level: null }).expect(200, { level: null });
    await t.http().put('/v1/conversations/nope/bot-level').set(bearer(owner)).send({ level: null }).expect(404);
  });
});
