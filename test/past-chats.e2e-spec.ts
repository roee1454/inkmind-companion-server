import { createHmac } from 'node:crypto';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { BotTurnScheduler } from '../src/domain/conversations/turns/registry.service.js';
import { openAllWeek } from './helpers/dates.js';
import { makeConversation, makeCustomer } from './helpers/factories.js';
import { addMember, bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
const PHONE = '+972501234567';
type Sent = { key: string; fromStudio: boolean; kind: string; body: string | null; sentAt: string };

/** BC-202: chats from before the studio worked here are history until somebody writes in them again. */
describe('Past chats (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let noa: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    noa = await addMember(t, owner, { name: 'Noa Artist', email: 'noa@studio.test' });
    await t.app.get(SettingsService).update({ botLevel: 'free', botScheduleMode: 'always_on' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const call = (method: 'get' | 'post' | 'delete', path: string, body?: object, as = owner) => t.http()[method](`/v1${path}`).set(bearer(as)).send(body);
  /** The nth message of a chat, a minute after the one before it. */
  const said = (n: number, data: Partial<Sent> = {}): Sent => ({
    key: `K${n}`,
    fromStudio: n % 2 === 0,
    kind: 'text',
    body: `הודעה ${n}`,
    sentAt: new Date(Date.UTC(2026, 9, 1, 10, n)).toISOString(),
    ...data,
  });
  const bring = (chats: object[], as = owner) => call('post', '/past-chats/import', { chats }, as);
  const list = async (query = '') => (await call('get', `/past-chats${query}`).expect(200)).body as { items: Record<string, unknown>[]; total: number; nextCursor: string | null };
  const inbox = async () => (await call('get', '/conversations').expect(200)).body as Record<string, unknown>[];
  let seq = 0;
  const customerWrites = async (body: string) => {
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_TEST',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: 'PN_TEST' },
                contacts: [{ profile: { name: 'Dana' }, wa_id: PHONE.slice(1) }],
                messages: [{ from: PHONE.slice(1), id: `wamid.past.${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } }],
              },
            },
          ],
        },
      ],
    });
    const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await t.http().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw).expect(200);
  };

  describe('bringing chats in', () => {
    it('keeps them apart from customers and conversations, newest first', async () => {
      const res = await bring([
        { phone: '972501234567', name: 'דנה קעקוע גב 2', messages: [said(1), said(2)] },
        { phone: '+972521111111', name: null, profileName: 'yossi', messages: [said(5, { kind: 'image', body: null })] },
      ]).expect(200);
      expect(res.body).toEqual({ chats: 2, addedMessages: 3, joined: 0 });
      expect(await list()).toMatchObject({
        total: 2,
        nextCursor: null,
        items: [
          { phone: '+972521111111', name: null, profileName: 'yossi', messageCount: 1, lastMessageKind: 'image', lastMessagePreview: '', lastMessageFromStudio: false },
          { phone: PHONE, name: 'דנה קעקוע גב 2', profileName: null, messageCount: 2, lastMessagePreview: 'הודעה 2', lastMessageFromStudio: true, conversationId: null },
        ],
      });
      expect(await t.prisma.customer.count()).toBe(0);
      expect(await inbox()).toEqual([]);
    });

    it('adds nothing twice, and a later part of a chat moves its last message', async () => {
      await bring([{ phone: PHONE, name: 'דנה', messages: [said(1), said(2)] }]).expect(200);
      expect((await bring([{ phone: PHONE, name: null, messages: [said(2), said(3)] }]).expect(200)).body.addedMessages).toBe(1);
      // An earlier part, sent last, leaves the last message where it was.
      await bring([{ phone: PHONE, name: 'דנה', messages: [said(0)] }]).expect(200);
      expect((await list()).items).toMatchObject([{ name: 'דנה', messageCount: 4, lastMessagePreview: 'הודעה 3' }]);
    });

    it('takes text a phone’s database may hold, and refuses a chat with no real number', async () => {
      await bring([{ phone: PHONE, name: 'דנה\u0000', messages: [said(1, { body: 'שלום\u0000 🖤' })] }]).expect(200);
      expect((await list()).items).toMatchObject([{ name: 'דנה', lastMessagePreview: 'שלום 🖤' }]);
      await bring([{ phone: '12', name: null, messages: [said(1)] }]).expect(400);
      await bring([{ phone: 'someone', name: null, messages: [said(1)] }]).expect(400);
      await bring([{ phone: PHONE, name: null, messages: [] }]).expect(400);
    });

    it('is for the owner and admins; everyone reads', async () => {
      await bring([{ phone: PHONE, name: 'דנה', messages: [said(1)] }], noa).expect(403);
      await bring([{ phone: PHONE, name: 'דנה', messages: [said(1)] }]).expect(200);
      const id = (await list()).items[0]!.id as string;
      await call('get', `/past-chats/${id}`, undefined, noa).expect(200);
      await call('delete', `/past-chats/${id}`, undefined, noa).expect(403);
      await call('delete', '/past-chats', undefined, noa).expect(403);
    });

    it('finds by name and by number, and pages', async () => {
      await bring([
        { phone: PHONE, name: 'דנה', messages: [said(1)] },
        { phone: '+972521111111', name: 'Yossi', messages: [said(1)] },
        { phone: '+972522222222', name: null, profileName: 'Dana B', messages: [said(3)] },
      ]).expect(200);
      expect((await list('?q=yos')).items).toMatchObject([{ name: 'Yossi' }]);
      expect((await list('?q=dana')).items).toMatchObject([{ name: null, profileName: 'Dana B' }]);
      expect((await list('?q=052-222')).items).toMatchObject([{ phone: '+972522222222' }]);
      const first = await list('?limit=2');
      expect(first).toMatchObject({ total: 3 });
      const second = await list(`?limit=2&cursor=${first.nextCursor}`);
      expect(second.nextCursor).toBeNull();
      expect(new Set([...first.items, ...second.items].map((c) => c.id)).size).toBe(3);
      expect((await call('get', '/past-chats?cursor=nonsense').expect(400)).body.code).toBe('invalid_cursor');
    });

    it('pages back through the messages, also when two came in the same second', async () => {
      const same = said(2).sentAt;
      await bring([{ phone: PHONE, name: 'דנה', messages: [said(1), said(2), said(3, { sentAt: same }), said(4, { kind: 'audio', body: null })] }]).expect(200);
      const id = (await list()).items[0]!.id as string;
      const last = (await call('get', `/past-chats/${id}/messages?limit=2`).expect(200)).body;
      expect(last.hasMore).toBe(true);
      expect(last.messages[1]).toMatchObject({ kind: 'audio', body: '', fromStudio: true });
      const before = (await call('get', `/past-chats/${id}/messages?limit=2&before=${last.messages[0].id}`).expect(200)).body;
      expect(before.hasMore).toBe(false);
      expect([...before.messages, ...last.messages].map((m: { body: string }) => m.body).sort()).toEqual(['', 'הודעה 1', 'הודעה 2', 'הודעה 3']);
      expect((await call('get', '/past-chats/nope/messages').expect(404)).body.code).toBe('past_chat_not_found');
    });

    it('can be taken back, one chat or all of them, and leaves what became a conversation', async () => {
      const customer = await makeCustomer(t, { phone: '+972530000000' });
      await makeConversation(t, customer.id);
      await bring(['+972530000000', PHONE, '+972521111111', '+972522222222'].map((phone) => ({ phone, name: null, messages: [said(1)] }))).expect(200);
      const id = (await list()).items[0]!.id as string;
      await call('delete', `/past-chats/${id}`).expect(204);
      await call('delete', `/past-chats/${id}`).expect(404);
      expect((await list()).total).toBe(2);
      await call('delete', '/past-chats').expect(204);
      expect((await list()).total).toBe(0);
      expect(await t.prisma.pastMessage.count()).toBe(1);
    });
  });

  describe('becoming a conversation', () => {
    const bringDana = () => bring([{ phone: PHONE, name: 'דנה קעקוע גב 2', messages: [said(1), said(2)] }]).expect(200);

    it('when the person writes: in the inbox under the name staff saved, in the hands of staff, who are notified; the bot says nothing', async () => {
      await bringDana();
      await customerWrites('היי, חזרתי בקשר לקעקוע');
      const [row] = await inbox();
      expect(row).toMatchObject({ customerName: 'דנה קעקוע גב 2', control: 'staff', status: 'staff_handling', archivedAt: null, unreadCount: 1 });
      expect(row!.pastChatId).toEqual(expect.any(String));
      expect((await list()).total).toBe(0);
      expect((await call('get', `/past-chats/${String(row!.pastChatId)}`).expect(200)).body).toMatchObject({ conversationId: row!.id, messageCount: 2 });
      // Only what was said here is in the conversation: the old messages are never read as new ones.
      const { messages } = (await call('get', `/conversations/${String(row!.id)}/messages`).expect(200)).body;
      expect(messages).toMatchObject([{ direction: 'inbound', body: 'היי, חזרתי בקשר לקעקוע' }]);
      expect(t.app.get(BotTurnScheduler).has(row!.id as string)).toBe(false);
      expect(await t.prisma.botTurn.count()).toBe(0);
      expect(await t.prisma.notification.findMany()).toMatchObject([{ kind: 'whatsapp_message', title: 'דנה קעקוע גב 2', message: 'היי, חזרתי בקשר לקעקוע' }]);
      // A second message finds it as it is, still with staff.
      await customerWrites('אפשר לקבוע?');
      expect(await inbox()).toMatchObject([{ id: row!.id, control: 'staff', unreadCount: 2 }]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('leaves someone nobody knew with the bot', async () => {
      await bring([{ phone: '+972521111111', name: 'יוסי', messages: [said(1)] }]).expect(200);
      await customerWrites('היי');
      await vi.waitFor(async () => expect(await inbox()).toHaveLength(1));
      expect((await inbox())[0]).toMatchObject({ control: 'bot', customerName: 'Dana', pastChatId: null });
    });

    it('when staff resume it, with any approved template', async () => {
      await bringDana();
      const { conversationId } = (
        await call('post', '/conversations/start-with-template', {
          phone: PHONE,
          customerName: 'דנה קעקוע גב 2',
          templateName: 'booking_nudge',
          parameters: ['דנה'],
          initialStatus: 'staff_handling',
        }).expect(201)
      ).body as { conversationId: string };
      expect((await inbox())[0]).toMatchObject({ id: conversationId, control: 'staff', customerName: 'דנה קעקוע גב 2', pastChatId: expect.any(String) });
      expect((await list()).total).toBe(0);
    });

    it('at once, when the person already has a conversation, which goes on as it was', async () => {
      const customer = await makeCustomer(t, { phone: PHONE, name: 'Dana' });
      const conversation = await makeConversation(t, customer.id);
      expect((await bringDana()).body).toMatchObject({ joined: 1 });
      expect((await inbox())[0]).toMatchObject({ id: conversation.id, control: 'bot', customerName: 'Dana', pastChatId: expect.any(String) });
      expect((await list()).total).toBe(0);
      // Its row changed, so the live stream sends it again.
      expect(await t.prisma.changeLog.count({ where: { entity: 'conversation', entityId: conversation.id } })).toBeGreaterThan(1);
    });

    it('goes with the customer when they are deleted', async () => {
      const customer = await makeCustomer(t, { phone: PHONE });
      await makeConversation(t, customer.id);
      await bringDana();
      await t.prisma.customer.delete({ where: { id: customer.id } });
      expect(await t.prisma.pastChat.count()).toBe(0);
      expect(await t.prisma.pastMessage.count()).toBe(0);
    });
  });

  it('is a setup step: done once a chat was brought in, and can be skipped', async () => {
    const step = async () => ((await call('get', '/onboarding/setup').expect(200)).body as { steps: { id: string }[] }).steps.find((s) => s.id === 'past_chats');
    expect(await step()).toMatchObject({ stage: 3, done: false });
    await bring([{ phone: PHONE, name: null, messages: [said(1)] }]).expect(200);
    expect(await step()).toMatchObject({ done: true });
  });
});
