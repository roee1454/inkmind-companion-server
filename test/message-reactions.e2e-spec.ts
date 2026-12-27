import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { makeConversation, makeCustomer, makeMessage } from './helpers/factories.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** BC-198: an emoji on a message, from staff to the customer, and the quote a reply shows. What customers react with comes in the webhook specs. */
describe('Reactions and quotes (e2e)', () => {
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

  const open = async (data: Parameters<typeof makeConversation>[2] = {}) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, { control: 'bot', whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000), ...data });
    return { customer, conversation };
  };
  const react = (messageId: string, emoji: unknown) => t.http().put(`/v1/conversations/messages/${messageId}/reaction`).set(bearer(owner)).send({ emoji });
  const thread = async (id: string) => (await t.http().get(`/v1/conversations/${id}/messages`).set(bearer(owner)).expect(200)).body.messages as Record<string, unknown>[];

  it('sends the emoji on that message and leaves the conversation with the bot, where it was in the inbox', async () => {
    const { customer, conversation } = await open({ lastMessageAt: new Date('2026-12-01T10:00:00Z') });
    const message = await makeMessage(t, conversation.id);
    const res = await react(message.id, '🖤').expect(200);
    expect(res.body).toMatchObject({ id: message.id, studioReaction: '🖤', customerReaction: null });
    expect(t.whatsapp.sentReactions).toEqual([{ to: customer.phone, messageId: message.whatsappMessageId, emoji: '🖤' }]);
    expect(await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).toMatchObject({ control: 'bot', status: 'bot_active', lastMessageAt: conversation.lastMessageAt });
    expect(await t.prisma.message.count()).toBe(1);
  });

  it('another emoji replaces it, null takes it back, and the same one again sends nothing', async () => {
    const { conversation } = await open();
    const message = await makeMessage(t, conversation.id);
    await react(message.id, '👍').expect(200);
    await react(message.id, '👍').expect(200);
    await react(message.id, '👋🏽').expect(200);
    expect((await react(message.id, null).expect(200)).body.studioReaction).toBeNull();
    expect(t.whatsapp.sentReactions.map((r) => r.emoji)).toEqual(['👍', '👋🏽', '']);
  });

  it('takes one emoji and nothing else', async () => {
    const { conversation } = await open();
    const message = await makeMessage(t, conversation.id);
    for (const bad of ['', 'ok', '👍👍', '1', undefined]) await react(message.id, bad).expect(400);
    for (const good of ['❤️', '👨‍👩‍👧', '🙏🏿']) await react(message.id, good).expect(200);
  });

  it('refuses before sending: no such message, 24 hours passed, too old, never delivered, a note to the bot', async () => {
    const { conversation } = await open();
    const code = async (id: string, status: number) => (await react(id, '👍').expect(status)).body.code as string;
    expect(await code('nope', 404)).toBe('message_not_found');
    const old = await makeMessage(t, conversation.id, { timestamp: new Date(Date.now() - 31 * 86_400_000) });
    expect(await code(old.id, 409)).toBe('message_not_reactable');
    const failed = await makeMessage(t, conversation.id, { direction: 'outbound', senderType: 'staff', status: 'failed' });
    expect(await code(failed.id, 409)).toBe('message_not_reactable');
    const note = await makeMessage(t, conversation.id, { direction: 'outbound', senderType: 'staff', whatsappMessageId: 'internal_staff_9' });
    expect(await code(note.id, 409)).toBe('message_not_reactable');
    const closed = await open({ whatsappWindowExpiresAt: new Date(Date.now() - 1000) });
    expect(await code((await makeMessage(t, closed.conversation.id)).id, 409)).toBe('whatsapp_window_closed');
    expect(t.whatsapp.sentReactions).toEqual([]);
  });

  it('a reaction WhatsApp refused is not shown as sent', async () => {
    const { conversation } = await open();
    const message = await makeMessage(t, conversation.id);
    t.whatsapp.failSendWith = new WhatsAppApiError('Re-engagement message', 131047, 'x', 400);
    expect((await react(message.id, '👍').expect(409)).body.code).toBe('whatsapp_window_closed');
    t.whatsapp.failSendWith = new WhatsAppApiError('boom', 1, 'x', 400);
    expect((await react(message.id, '👍').expect(502)).body.code).toBe('whatsapp_send_failed');
    expect((await thread(conversation.id))[0]).toMatchObject({ studioReaction: null });
  });

  it('a reply carries what it answers, also when that message is on an earlier page', async () => {
    const { conversation } = await open();
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
    const asked = await makeMessage(t, conversation.id, { body: 'כמה זה עולה?', timestamp: at(9) });
    await makeMessage(t, conversation.id, { timestamp: at(5) });
    const res = await t.http().post(`/v1/conversations/${conversation.id}/messages`).set(bearer(owner)).send({ body: 'שולח הערכה', replyToWamid: asked.whatsappMessageId }).expect(201);
    const quoted = { id: asked.id, senderType: 'customer', senderStaffName: null, type: 'text', body: 'כמה זה עולה?' };
    expect(res.body.quoted).toEqual(quoted);
    expect(t.whatsapp.sentText.at(-1)).toMatchObject({ replyToWamid: asked.whatsappMessageId });
    const page = (await t.http().get(`/v1/conversations/${conversation.id}/messages?limit=1`).set(bearer(owner)).expect(200)).body.messages;
    expect(page).toMatchObject([{ body: 'שולח הערכה', quoted }]);

    const answered = await makeMessage(t, conversation.id, { replyToWamid: res.body.whatsappMessageId });
    const lost = await makeMessage(t, conversation.id, { replyToWamid: 'wamid.before-us' });
    const all = await thread(conversation.id);
    expect(all.find((m) => m.id === answered.id)!.quoted).toMatchObject({ senderType: 'staff', senderStaffName: owner.staff.name });
    expect(all.find((m) => m.id === lost.id)).toMatchObject({ quoted: null, replyToWamid: 'wamid.before-us' });
  });

  it('the reaction messages kept before BC-198 are not listed', async () => {
    const { conversation } = await open();
    await makeMessage(t, conversation.id, { body: 'היי' });
    await makeMessage(t, conversation.id, { type: 'reaction', body: '👍', replyToWamid: 'wamid.X' });
    expect((await thread(conversation.id)).map((m) => m.body)).toEqual(['היי']);
  });
});
