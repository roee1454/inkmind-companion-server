import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BotDraftService } from '../src/flows/staff-actions/conversation/draft.service.js';
import { BookingEngineService } from '../src/flows/booking-engine/booking-engine.service.js';
import { PARKED_ACK } from '../src/flows/booking-engine/reply/parked.rules.js';
import { StaffHoldAck } from '../src/flows/booking-engine/inbound/hold-ack.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { customer, engineStudio } from './helpers/acceptance.js';
import { makeMessage } from './helpers/factories.js';
import { bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const ACK = 'קיבלתי 🖤 ההודעה שלך כבר אצל הצוות, ומישהו מהסטודיו יענה לך כאן בהקדם.';
const parkedReply = (message: string, ...parked: { question: string; topic: string }[]) => JSON.stringify({ message, parked });

/**
 * BC-087: a question the bot cannot answer waits for staff while the bot keeps the booking going. BC-088: the customer
 * hears that staff have it when the bot hands over, and when they write before staff answered.
 */
describe('Bot parks a question and keeps booking (BC-087, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    t.bookingTimers.reset();
    owner = await engineStudio(t, { parkUnknownQuestions: true });
  });
  afterAll(() => t.close());

  /** A customer whose tattoo request waits for its details, with the studio's one artist. */
  const midBooking = async () => {
    const c = await customer(t, 'דנה');
    await c.says('רוצה קעקוע אצל רואי', { intent: 'book', kind: 'session', artist: 'רואי' });
    expect((await c.request())!.state).toBe('collecting_details');
    return c;
  };
  const conversationOf = (id: string) => t.prisma.conversation.findUniqueOrThrow({ where: { id } });

  it('parks the question, tells staff, keeps the conversation and goes back to the details', async () => {
    const c = await midBooking();
    const said = await c.says('יש חניה ליד הסטודיו?', { intent: 'question', question: 'יש חניה ליד הסטודיו?' }, {
      phrased: parkedReply('את זה אני בודק עם הצוות, ומישהו יחזור אליך כאן. בינתיים, מה הרעיון לקעקוע?', { question: 'האם יש חניה ליד הסטודיו', topic: 'parking' }),
    });
    expect(said.reply).toContain('בינתיים, מה הרעיון');
    expect((await conversationOf(c.conversation.id)).control).toBe('bot');
    const [q] = await t.prisma.parkedQuestion.findMany({ where: { conversationId: c.conversation.id } });
    const turn = await t.prisma.botTurn.findFirstOrThrow({ where: { conversationId: c.conversation.id }, orderBy: { createdAt: 'desc' } });
    expect(q).toMatchObject({ topic: 'parking', state: 'open', askCount: 1, customerWords: 'יש חניה ליד הסטודיו?', botTurnId: turn.id, bookingRequestId: (await c.request())!.id });
    expect(turn.outcome).toBe('sent');
    expect(await t.prisma.notification.findFirstOrThrow({ where: { title: 'שאלה של לקוח מחכה לתשובה' } })).toMatchObject({ link: `/conversations/${c.conversation.id}` });
    // The phraser was told to go back to the booking: what the request still misses.
    expect(t.models.phraserPrompts.at(-1)).toContain('לחזור להזמנה');
    expect(t.models.phraserPrompts.at(-1)).toContain('חסר:');
    expect(t.bookingTimers.of('reminder_due').filter((j) => j.entity === 'parked_questions')).toHaveLength(1);
  });

  it('a text that forgot to tell the customer gets the fixed line; the same topic again is counted on the open question', async () => {
    const c = await midBooking();
    const first = await c.says('יש חניה?', { intent: 'question', question: 'יש חניה?' }, { phrased: parkedReply('מה הרעיון לקעקוע?', { question: 'חניה', topic: 'parking' }) });
    expect(first.reply).toContain(PARKED_ACK);
    await c.says('ומה עם חניה?', { intent: 'question', question: 'ומה עם חניה?' }, { phrased: parkedReply('זה עדיין אצל הצוות. מה הרעיון?', { question: 'חניה', topic: 'parking' }) });
    const rows = await t.prisma.parkedQuestion.findMany({ where: { conversationId: c.conversation.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.askCount).toBe(2);
    // The second time the phraser knew it was already passed on.
    expect(t.models.phraserPrompts.at(-1)).toContain('כבר העברת לצוות ועוד אין תשובה');
  });

  it('price is never parked, and a medical question goes to a person with the fixed line', async () => {
    const c = await midBooking();
    await c.says('כמה זה עולה?', { intent: 'question', question: 'כמה זה עולה?' }, { phrased: parkedReply('המקעקע נותן הערכה עם טווח מחיר, זה משתנה מקעקוע לקעקוע. מה הרעיון?', { question: 'מחיר', topic: 'price' }) });
    expect(await t.prisma.parkedQuestion.count()).toBe(0);
    expect((await conversationOf(c.conversation.id)).control).toBe('bot');

    const medical = await c.says('אני בהריון, זה בסדר?', { intent: 'question', question: 'אני בהריון, זה בסדר?' }, { phrased: parkedReply('אבדוק עם הצוות.', { question: 'קעקוע בהריון', topic: 'health' }) });
    expect(medical.reply).toBe(ACK);
    const conv = await conversationOf(c.conversation.id);
    expect(conv).toMatchObject({ control: 'staff', staffCallReason: 'consultation_alert' });
    expect(await t.prisma.parkedQuestion.count()).toBe(0);
  });

  it('with parking off, the promise is kept the old way: staff take the conversation', async () => {
    await t.app.get(SettingsService).update({ parkUnknownQuestions: false });
    const c = await midBooking();
    await c.says('אפשר להביא כלב?', { intent: 'question', question: 'אפשר להביא כלב?' }, { phrased: parkedReply('אבדוק עם הסטודיו ואחזור אליך.', { question: 'האם אפשר להביא כלב', topic: 'studio_policy' }) });
    expect(await t.prisma.parkedQuestion.count()).toBe(0);
    expect(await conversationOf(c.conversation.id)).toMatchObject({ control: 'staff', staffCallReason: 'unhandled_query' });
  });

  it('a staff answer keeps the bot in charge, and the next turn reads it as an aside, not as staff taking over', async () => {
    const c = await midBooking();
    await c.says('יש חניה?', { intent: 'question', question: 'יש חניה?' }, { phrased: parkedReply('בודק עם הצוות. מה הרעיון?', { question: 'חניה', topic: 'parking' }) });
    const q = await t.prisma.parkedQuestion.findFirstOrThrow();
    await t.http().post(`/v1/parked-questions/${q.id}/answer`).set(bearer(owner)).send({ text: 'יש חניון כחול-לבן ממש ליד 🖤' }).expect(201);
    expect((await conversationOf(c.conversation.id)).control).toBe('bot');

    const prompts = t.models.catchUpPrompts.length;
    const next = await c.says('מעולה תודה. גוקו ברגל, 10 ס"מ', { intent: 'give_details', description: 'גוקו', placement: 'רגל', size: 10 });
    expect(next.outcome).toMatchObject({ ran: true, delivery: 'send' });
    // No catch-up read: staff did not take over the conversation.
    expect(t.models.catchUpPrompts.length).toBe(prompts);
    expect(t.models.interpreterPrompts.at(-1)).toContain('תשובת הצוות לשאלה שהבוט העביר אליהם');
  });

  it('reminds staff, then tells everyone; never expires', async () => {
    const c = await midBooking();
    await c.says('יש חניה?', { intent: 'question', question: 'יש חניה?' }, { phrased: parkedReply('בודק עם הצוות. מה הרעיון?', { question: 'חניה', topic: 'parking' }) });
    const engine = t.app.get(BookingEngineService);
    const reminder = t.bookingTimers.of('reminder_due').find((j) => j.entity === 'parked_questions')!;
    expect(await engine.fire(reminder, new Date(new Date(reminder.at).getTime() + 60_000))).toBe('fired');
    expect(await t.prisma.parkedQuestion.findFirstOrThrow()).toMatchObject({ state: 'reminded' });
    expect(await t.prisma.notification.count({ where: { title: 'תזכורת: שאלה מחכה לתשובה' } })).toBe(1);
    const escalate = t.bookingTimers.of('escalate_due').find((j) => j.entity === 'parked_questions')!;
    // Set when the reminder fired: the escalation is four more hours (six from the question).
    expect(new Date(escalate.at).getTime() - Date.now()).toBeGreaterThan(4 * 3_600_000 - 60_000);
    expect(await engine.fire(escalate, new Date(new Date(escalate.at).getTime() + 60_000))).toBe('fired');
    expect(await t.prisma.parkedQuestion.findFirstOrThrow()).toMatchObject({ state: 'escalated' });
    expect(await t.prisma.notification.count({ where: { title: 'שאלה בלי תשובה כבר הרבה זמן' } })).toBe(1);
    // An answered question's timer is stale.
    await t.http().post(`/v1/parked-questions/${(await t.prisma.parkedQuestion.findFirstOrThrow()).id}/answer`).set(bearer(owner)).send({ text: 'יש חניה' }).expect(201);
    expect(await engine.fire(escalate, new Date(new Date(escalate.at).getTime() + 120_000))).toBe('stale');
  });

  it('a dropped draft at supervised cancels the questions it promised', async () => {
    await t.app.get(SettingsService).update({ botLevel: 'supervised' });
    const c = await midBooking();
    await c.says('יש חניה?', { intent: 'question', question: 'יש חניה?' }, { phrased: parkedReply('בודק עם הצוות. מה הרעיון?', { question: 'חניה', topic: 'parking' }) });
    const draft = await t.app.get(BotDraftService).pending(c.conversation.id);
    expect(draft.draft).not.toBeNull();
    await t.app.get(BotDraftService).discard(c.conversation.id, draft.draft!.turnId);
    expect(await t.prisma.parkedQuestion.findFirstOrThrow()).toMatchObject({ state: 'cancelled', resolution: 'draft_discarded' });
  });
});

describe('Staff have your message (BC-088, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t);
  });
  afterAll(() => t.close());

  it('after the bot handed over, a customer who writes before staff did hears it, once an hour, and not after staff wrote', async () => {
    const c = await customer(t, 'דנה');
    const handed = await c.says('אני רוצה לדבר עם בן אדם', { intent: 'wants_human' });
    expect(handed.reply).toBe(ACK);
    expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('staff');

    const ack = t.app.get(StaffHoldAck);
    await makeMessage(t, c.conversation.id, { body: 'הלו?' });
    // The handoff itself said it a moment ago.
    expect(await ack.customerWrote(c.conversation.id)).toBe(false);
    expect(await ack.customerWrote(c.conversation.id, new Date(Date.now() + 61 * 60_000))).toBe(true);
    expect(t.whatsapp.sentText.at(-1)!.body).toBe(ACK);

    await makeMessage(t, c.conversation.id, { direction: 'outbound', senderType: 'staff', senderStaffId: owner.staff.id, body: 'היי דנה, אני כאן' });
    expect(await ack.customerWrote(c.conversation.id, new Date(Date.now() + 3 * 3_600_000))).toBe(false);
  });
});
