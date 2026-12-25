import { SettingsService } from '../src/domain/settings/settings.service.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import { makeConversation, makeCustomer } from './helpers/factories.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** Staff decision cards of the new engine: listed from the waiting entities, decided through the machines, said to the customer. */
describe('Booking engine cards (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ studioName: 'Inkmind', healthDeclarationFormUrl: 'https://forms.example.com/health', botLevel: 'free' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const request = async (data: object, conversation: Parameters<typeof makeConversation>[2] = {}) => {
    const c = await makeCustomer(t, { name: 'דנה' });
    const conv = await makeConversation(t, c.id, conversation);
    return t.prisma.bookingRequest.create({
      data: { customerId: c.id, conversationId: conv.id, kind: 'session', staffId: owner.staff.id, details: { description: 'ורד', placement: 'אמה', size: 8 }, ...data },
    });
  };
  const decide = (kind: string, id: string, decision: object, status: number) =>
    t.http().post(`/v1/bot-cards/${kind}/${id}`).set(bearer(owner)).send({ decision }).expect(status);

  it('an estimate card: listed, decided, and the range said to the customer', async () => {
    const r = await request({ state: 'awaiting_estimate' });
    const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
    // B-27: the card names the customer's conversation, where the app shows it beside the messages.
    expect(body.cards).toMatchObject([{ kind: 'estimate', entityId: r.id, customerName: 'דנה', conversationId: r.conversationId, details: { placement: 'אמה' } }]);

    t.models.phrasings.push('מתי נוח לך?');
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } }, 204);
    expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({
      state: 'choosing_slot',
      estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 },
    });
    // B-72: the estimate itself is a fixed text; only the question after it is phrased.
    expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([`${owner.staff.name} העריך: 800-1200 ₪ (טווח, לא מחיר סופי), וסשן של כ־3 שעות. המקדמה היא 200 ₪, והיא יורדת מהמחיר הסופי.`, 'מתי נוח לך?']);
    await decide('estimate', r.id, { action: 'decline' }, 409);
  });

  it('BC-174: a price without a length or a deposit is refused, and nothing is said', async () => {
    const r = await request({ state: 'awaiting_estimate' });
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180 } }, 400);
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, deposit: 100 } }, 400);
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 1300 } }, 400);
    expect(t.whatsapp.sentText).toEqual([]);
  });

  it('B4: after the estimate, the day the customer named before is checked and its free hours offered, not asked again', async () => {
    const day = inDays(5);
    const r = await request({ state: 'awaiting_estimate', details: { description: 'ורד', placement: 'אמה', size: 8, slotText: ymd(day) } });
    t.models.phrasings.push('בדקתי את היום שביקשת, אלה השעות הפנויות בו');
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } }, 204);
    const conversation = await t.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } });
    const question = conversation.botQuestion as { kind: string; options: { value: string }[] };
    expect(question.kind).toBe('choose_slot');
    expect(question.options.length).toBeGreaterThan(0);
    for (const o of question.options) expect(new Date(o.value).toDateString()).toBe(day.toDateString());
    expect(t.models.phraserPrompts.at(-1)).toContain('הלקוח ביקש קודם');
  });

  it('B3: a saved day that has passed is said as passed, not moved a week on', async () => {
    const passed = inDays(-3);
    const r = await request({ state: 'awaiting_estimate', details: { description: 'ורד', placement: 'אמה', size: 8, slotText: ymd(passed) } });
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } }, 204);
    const conversation = await t.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } });
    const options = (conversation.botQuestion as { options: { value: string }[] }).options.map((o) => new Date(o.value).toDateString());
    // A week after the passed day is in four days.
    expect(options).not.toContain(inDays(4).toDateString());
    expect(t.models.phraserPrompts.at(-1)).toContain('היום הזה כבר עבר');
  });

  it('BC-069/BC-071: the card links the inspiration pictures, also one whose file arrived after the bot read it', async () => {
    const r = await request({ state: 'awaiting_estimate' });
    const late = await t.prisma.message.create({
      data: { conversationId: r.conversationId!, whatsappMessageId: 'wamid.B', direction: 'inbound', senderType: 'customer', type: 'image', body: '', timestamp: new Date() },
    });
    await t.prisma.bookingRequest.update({
      where: { id: r.id },
      data: { details: { description: 'ורד', placement: 'אמה', size: 8, references: ['messages/wamid.A/rose.jpg', `message:${late.id}`, 'message:gone'] } },
    });
    const list = async () => (await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200)).body.cards[0].referenceImages;
    expect(await list()).toEqual([expect.objectContaining({ name: 'rose.jpg' })]);
    await t.prisma.message.update({ where: { id: late.id }, data: { mediaKey: 'messages/wamid.B/sketch.png' } });
    expect((await list()).map((i: { name: string }) => i.name)).toEqual(['rose.jpg', 'sketch.png']);
  });

  it('approving a slot holds it and sends the health form link', async () => {
    const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10), estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 } });
    await decide('approval', r.id, { action: 'approve' }, 204);
    const after = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(after).toMatchObject({ state: 'approved', softHold: false });
    const form = await t.prisma.healthForm.findFirstOrThrow({ where: { appointmentId: after.appointmentId! } });
    expect(t.whatsapp.sentText[0]!.body).toContain(`https://forms.example.com/health?token=${form.token}`);
  });

  it('a rejection sends the reason; "other" needs the staff text', async () => {
    const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10) });
    await decide('approval', r.id, { action: 'reject', reason: 'other' }, 400);
    await decide('approval', r.id, { action: 'estimate', estimate: { priceMin: 1, priceMax: 2, durationMinutes: 60, deposit: 0 } }, 400);
    t.models.phrasings.push('מתי עוד נוח לך?');
    await decide('approval', r.id, { action: 'reject', reason: 'other', text: 'רואי בחופש באותו שבוע' }, 204);
    expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ state: 'choosing_slot', proposedStart: null });
    expect(t.whatsapp.sentText[0]!.body).toContain('רואי בחופש באותו שבוע');
  });

  it('B-22: an artist who declines is remembered and not offered again for the request', async () => {
    const other = await t.prisma.staff.create({ data: { name: 'מאיה', email: 'maya@example.com', role: 'staff', workHours: openAllWeek() } });
    const r = await request({ state: 'awaiting_estimate' });
    t.models.phrasings.push('רואי לא יוכל לקחת את זה. אפשר עם מאיה');
    await decide('estimate', r.id, { action: 'decline' }, 204);
    const after = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect(after).toMatchObject({ state: 'choosing_artist', staffId: null, details: { declinedArtists: [owner.staff.id] } });
    const question = (await t.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } })).botQuestion as { options?: { value: string }[] } | null;
    expect(question?.options?.map((o) => o.value)).toEqual([other.id]);
  });

  it('B-29: at the supervised level the phrased answer to a card waits for staff as a draft', async () => {
    await t.app.get(SettingsService).update({ botLevel: 'supervised' });
    const r = await request({ state: 'awaiting_estimate' });
    t.models.phrasings.push('רואי העריך 800-1200 ₪ ו־3 שעות. מתי נוח לך?');
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } }, 204);
    expect(t.whatsapp.sentText).toEqual([]);
    const draft = await t.prisma.botTurn.findFirst({ where: { conversationId: r.conversationId!, outcome: null } });
    expect(draft?.replyText).toContain('800-1200');
  });
  it('BC-066: a decision gives a conversation staff held back to the bot, which goes on with the customer', async () => {
    const r = await request({ state: 'awaiting_estimate' }, { control: 'staff', status: 'escalated', isStaffCalled: true, staffCallReason: 'unhandled_query' });
    t.models.phrasings.push('מתי נוח לך?');
    await decide('estimate', r.id, { action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } }, 204);
    expect(await t.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } })).toMatchObject({
      control: 'bot',
      status: 'bot_active',
      isStaffCalled: false,
    });
    // The estimate as written, and the bot's own words after it.
    expect(t.whatsapp.sentText).toHaveLength(2);
  });

  it('BC-066: a paused conversation stays paused after a decision', async () => {
    const until = inDays(1);
    const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10), estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 } }, { control: 'paused', pausedUntil: until });
    await decide('approval', r.id, { action: 'approve' }, 204);
    expect(await t.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } })).toMatchObject({ control: 'paused' });
    // BC-100: nothing is sent while it is paused; what the decision would have said waits for staff.
    expect(t.whatsapp.sentText).toEqual([]);
    const draft = await t.prisma.botTurn.findFirst({ where: { conversationId: r.conversationId!, outcome: null } });
    expect(draft?.replyText).toContain('https://forms.example.com/health?token=');
  });

  it('BC-100: a blocked customer gets nothing after a decision, and no draft waits', async () => {
    const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10), estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 } }, { control: 'blocked' });
    await decide('approval', r.id, { action: 'approve' }, 204);
    expect(t.whatsapp.sentText).toEqual([]);
    expect(await t.prisma.botTurn.count({ where: { conversationId: r.conversationId! } })).toBe(0);
  });
});
