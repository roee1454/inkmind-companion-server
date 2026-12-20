import { ParkedQuestionsService } from '../src/domain/conversations/parked-questions/parked-questions.service.js';
import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { makeConversation, makeCustomer, makeMessage } from './helpers/factories.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

// BC-087: staff answer a question the bot parked, without taking the conversation from the bot.
describe('Parked questions (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let parked: ParkedQuestionsService;

  beforeAll(async () => {
    t = await createTestApp();
    parked = t.app.get(ParkedQuestionsService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.settings.create({ data: { studioName: 'Inkmind', timezone: 'Asia/Jerusalem', currency: 'ILS' } });
  });
  afterAll(() => t.close());

  const open = async (data: Parameters<typeof makeConversation>[2] = {}) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000), control: 'bot', ...data });
    const asked = await makeMessage(t, conversation.id, { body: 'יש חניה ליד הסטודיו?', direction: 'inbound', senderType: 'customer' });
    const q = await t.prisma.$transaction((tx) =>
      parked.park(tx, { conversationId: conversation.id, customerId: customer.id, topic: 'parking', question: 'האם יש חניה ליד הסטודיו', customerWords: asked.body, messageId: asked.id }),
    );
    return { customer, conversation, asked, id: q.id };
  };
  const get = (path: string) => t.http().get(`/v1${path}`).set(bearer(owner));
  const post = (path: string, body: object = {}) => t.http().post(`/v1${path}`).set(bearer(owner)).send(body);

  it('lists the open questions with their conversation, and counts them on the inbox row', async () => {
    const { conversation, asked, id } = await open();
    const { body } = await get('/parked-questions').expect(200);
    expect(body.questions).toEqual([
      expect.objectContaining({
        id,
        conversationId: conversation.id,
        customerName: 'דנה',
        topic: 'parking',
        question: 'האם יש חניה ליד הסטודיו',
        customerWords: 'יש חניה ליד הסטודיו?',
        messageId: asked.id,
        state: 'open',
        askCount: 1,
        request: null,
        language: 'he',
        answer: null,
      }),
    ]);
    const inbox = await get('/conversations').expect(200);
    expect(inbox.body[0].openParkedQuestions).toBe(1);
  });

  it('counts the same topic asked again on the open question, and tells staff at most once an hour', async () => {
    const { conversation, customer, id } = await open();
    const again = await t.prisma.$transaction((tx) => parked.park(tx, { conversationId: conversation.id, customerId: customer.id, topic: 'parking', question: 'ומה עם חניה?' }));
    expect(again).toEqual({ id, created: false, step: null });
    const later = await t.prisma.$transaction((tx) =>
      parked.park(tx, { conversationId: conversation.id, customerId: customer.id, topic: 'parking', question: 'חניה?', now: new Date(Date.now() + 2 * 3_600_000) }),
    );
    expect(later).toMatchObject({ id, created: false, step: { ok: true, effects: ['notify_asked_again'] } });
    expect(await t.prisma.parkedQuestion.findUniqueOrThrow({ where: { id } })).toMatchObject({ askCount: 3, state: 'open' });
    // Another topic is another question; `other` questions are told apart by their words.
    const other = await t.prisma.$transaction((tx) => parked.park(tx, { conversationId: conversation.id, customerId: customer.id, topic: 'other', question: 'אפשר להביא כלב?' }));
    expect(other.created).toBe(true);
  });

  it('sends the answer as staff without taking the conversation, and refuses a second one', async () => {
    const { customer, conversation, id } = await open();
    const res = await post(`/parked-questions/${id}/answer`, { text: 'לגבי החניה: יש חניון כחול לבן ממול' }).expect(201);
    expect(res.body).toMatchObject({ senderType: 'staff', body: 'לגבי החניה: יש חניון כחול לבן ממול', answersParkedQuestion: id });
    expect(t.whatsapp.sentText).toMatchObject([{ to: customer.phone, body: 'לגבי החניה: יש חניון כחול לבן ממול' }]);
    const c = await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(c).toMatchObject({ control: 'bot', status: 'bot_active' });
    const q = await t.prisma.parkedQuestion.findUniqueOrThrow({ where: { id } });
    expect(q).toMatchObject({ state: 'answered', answerText: 'לגבי החניה: יש חניון כחול לבן ממול', answeredById: owner.staff.id, answerMessageId: res.body.id });
    const second = await post(`/parked-questions/${id}/answer`, { text: 'שוב' }).expect(409);
    expect(second.body.code).toBe('parked_question_not_open');
    // The thread shows which question the bubble answers; the inbox no longer counts it.
    const thread = await get(`/conversations/${conversation.id}/messages`).expect(200);
    expect(thread.body.messages.find((m: { id: string }) => m.id === res.body.id).answersParkedQuestion).toBe(id);
    expect((await get('/conversations').expect(200)).body[0].openParkedQuestions).toBe(0);
    const all = await get(`/parked-questions?state=all&conversationId=${conversation.id}`).expect(200);
    expect(all.body.questions[0].answer).toMatchObject({ text: 'לגבי החניה: יש חניון כחול לבן ממול', byName: owner.staff.name });
    expect((await get('/parked-questions').expect(200)).body.questions).toEqual([]);
  });

  it('sends once for the same client id, and keeps the answer as an FAQ when staff ask for it', async () => {
    const { id } = await open();
    const clientId = '0b7a4a52-8e7e-4d2e-9a43-8a8f0f6c1e11';
    const body = { text: 'יש חניון ממול', clientId, saveAsFaq: { question: 'יש חניה ליד הסטודיו?' } };
    const first = await post(`/parked-questions/${id}/answer`, body).expect(201);
    const again = await post(`/parked-questions/${id}/answer`, body).expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(t.whatsapp.sentText).toHaveLength(1);
    expect(await t.prisma.faq.findMany({ select: { question: true, answer: true } })).toEqual([{ question: 'יש חניה ליד הסטודיו?', answer: 'יש חניון ממול' }]);
  });

  it('keeps the question open when the 24-hour window closed, and refuses a blocked customer and an empty text', async () => {
    const { id } = await open();
    t.whatsapp.failSendWith = new WhatsAppApiError('Re-engagement message', 131047, 'x', 400);
    const closed = await post(`/parked-questions/${id}/answer`, { text: 'יש חניון' }).expect(409);
    expect(closed.body.code).toBe('whatsapp_window_closed');
    expect((await t.prisma.parkedQuestion.findUniqueOrThrow({ where: { id } })).state).toBe('open');
    t.whatsapp.failSendWith = null;
    expect((await post(`/parked-questions/${id}/answer`, { text: '  ' }).expect(400)).body.code).toBe('empty_message');
    const blocked = await open({ control: 'blocked' });
    expect((await post(`/parked-questions/${blocked.id}/answer`, { text: 'x' }).expect(409)).body.code).toBe('conversation_blocked');
    expect((await post('/parked-questions/nope/answer', { text: 'x' }).expect(404)).body.code).toBe('parked_question_not_found');
  });

  it('resolves a question answered in the chat, with the staff message that answered it', async () => {
    const { conversation, asked, id } = await open();
    expect((await post(`/parked-questions/${id}/resolve`, { how: 'answered_in_chat', messageId: asked.id }).expect(400)).body.code).toBe('parked_answer_message_invalid');
    const reply = await makeMessage(t, conversation.id, { body: 'יש חניה', direction: 'outbound', senderType: 'staff' });
    await post(`/parked-questions/${id}/resolve`, { how: 'answered_in_chat', messageId: reply.id }).expect(204);
    expect(await t.prisma.parkedQuestion.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'resolved', resolution: 'answered_in_chat', answerMessageId: reply.id });
    expect((await post(`/parked-questions/${id}/resolve`, { how: 'not_needed' }).expect(409)).body.code).toBe('parked_question_not_open');
  });

  it('cancels the questions a dropped draft promised', async () => {
    const { conversation, id } = await open();
    const turn = await t.prisma.botTurn.create({ data: { conversationId: conversation.id, decision: { do: 'reply' }, replyText: 'טיוטה' } });
    await t.prisma.parkedQuestion.update({ where: { id }, data: { botTurnId: turn.id } });
    expect(await t.prisma.$transaction((tx) => parked.cancelForTurn(tx, turn.id))).toEqual([id]);
    expect(await t.prisma.parkedQuestion.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'cancelled', resolution: 'draft_discarded' });
  });
});
