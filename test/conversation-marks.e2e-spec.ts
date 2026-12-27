import { ConversationsService } from '../src/domain/conversations/conversations.service.js';
import { MessagesService } from '../src/domain/conversations/messages/messages.service.js';
import { conversationLink } from '../src/domain/notifications/notifications.rules.js';
import { NotificationsService } from '../src/domain/notifications/notifications.service.js';
import { NotificationAudienceService } from '../src/domain/notifications/audience/audience.service.js';
import { RelayService } from '../src/flows/live-sync/relay.service.js';
import type { ServerFrame } from '../src/flows/live-sync/protocol.rules.js';
import { makeConversation, makeCustomer, makeMessage } from './helpers/factories.js';
import { addMember, bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

/** BC-197: what staff do to an inbox row. Unread and archived are the studio's; pinned and muted are each member's own. */
describe('Conversation marks (e2e)', () => {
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
  });
  afterAll(() => t.close());

  const open = async (data: Parameters<typeof makeConversation>[2] = {}) => makeConversation(t, (await makeCustomer(t)).id, data);
  const mark = (id: string, body: object, as = owner) => t.http().patch(`/v1/conversations/${id}/marks`).set(bearer(as)).send(body);
  const row = async (id: string) =>
    ((await t.http().get('/v1/conversations').set(bearer(owner)).expect(200)).body as { id: string; unreadCount: number; markedUnread: boolean; archivedAt: string | null; pinnedBy: string[]; mutedBy: string[] }[]).find((c) => c.id === id)!;
  let sent = 0;
  const write = (conversationId: string, senderType: 'customer' | 'ai_bot' | 'staff') =>
    t.app.get(MessagesService).record({
      conversationId,
      whatsappMessageId: `wamid.mark.${++sent}`,
      direction: senderType === 'customer' ? 'inbound' : 'outbound',
      senderType,
      type: 'text',
      body: 'היי',
      timestamp: new Date(),
    });

  it('answers 404 for a conversation that is gone, 400 for nothing to change and for "read"', async () => {
    const c = await open();
    expect((await mark('nope', { pinned: true }).expect(404)).body.code).toBe('conversation_not_found');
    await mark(c.id, {}).expect(400);
    await mark(c.id, { unread: false }).expect(400);
  });

  describe('unread', () => {
    it('is for the whole studio, counts no message, and opening the conversation takes it off', async () => {
      const c = await open();
      await makeMessage(t, c.id, { seen: true });
      expect((await mark(c.id, { unread: true }, noa).expect(200)).body).toMatchObject({ id: c.id, markedUnread: true, unreadCount: 0 });
      expect(await row(c.id)).toMatchObject({ markedUnread: true, unreadCount: 0 });
      await t.http().post(`/v1/conversations/${c.id}/seen`).set(bearer(owner)).expect(200);
      expect((await row(c.id)).markedUnread).toBe(false);
    });
  });

  describe('archive', () => {
    const archived = async (data: Parameters<typeof makeConversation>[2] = {}) => {
      const c = await open(data);
      await mark(c.id, { archived: true }).expect(200);
      return c;
    };

    it('is for the whole studio, keeps the first time when repeated, and can be undone', async () => {
      const c = await archived();
      const first = (await row(c.id)).archivedAt;
      expect(first).not.toBeNull();
      await mark(c.id, { archived: true }, noa).expect(200);
      expect((await row(c.id)).archivedAt).toBe(first);
      expect((await mark(c.id, { archived: false }, noa).expect(200)).body.archivedAt).toBeNull();
    });

    it('a message of the customer or of staff brings it back; the bot’s own does not', async () => {
      const c = await archived();
      await write(c.id, 'ai_bot');
      expect((await row(c.id)).archivedAt).not.toBeNull();
      await write(c.id, 'customer');
      expect((await row(c.id)).archivedAt).toBeNull();

      const d = await archived();
      await write(d.id, 'staff');
      expect((await row(d.id)).archivedAt).toBeNull();
    });

    it('a call of the bot to staff brings it back, so nobody misses it', async () => {
      const c = await archived();
      await t.app.get(ConversationsService).escalate(c.id, 'שאלה על מחיר');
      expect((await row(c.id)).archivedAt).toBeNull();
    });

    it('a blocked customer who keeps writing stays in the archive', async () => {
      const c = await archived({ control: 'blocked' });
      await write(c.id, 'customer');
      expect((await row(c.id)).archivedAt).not.toBeNull();
    });
  });

  describe('pin', () => {
    it('is each member’s own', async () => {
      const c = await open();
      expect((await mark(c.id, { pinned: true }).expect(200)).body.pinnedBy).toEqual([owner.staff.id]);
      expect((await mark(c.id, { pinned: true }, noa).expect(200)).body.pinnedBy).toEqual([owner.staff.id, noa.staff.id].sort());
      expect((await mark(c.id, { pinned: false }).expect(200)).body.pinnedBy).toEqual([noa.staff.id]);
    });

    it('takes three, two at once included; pinning one again is no fourth, and an archived one takes no place', async () => {
      const [a, b, c, d] = [await open(), await open(), await open(), await open()];
      await mark(a.id, { pinned: true }).expect(200);
      await mark(b.id, { pinned: true }).expect(200);
      const both = await Promise.all([mark(c.id, { pinned: true }), mark(d.id, { pinned: true })]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(both.find((r) => r.status === 409)!.body.code).toBe('pin_limit_reached');
      await mark(a.id, { pinned: true }).expect(200);
      await mark(a.id, { archived: true }).expect(200);
      expect((await row(a.id)).pinnedBy).toEqual([owner.staff.id]);
      const refused = both[0]!.status === 409 ? c : d;
      await mark(refused.id, { pinned: true }).expect(200);
    });

    it('a refused pin changes nothing else that came with it', async () => {
      for (let i = 0; i < 3; i++) await mark((await open()).id, { pinned: true }).expect(200);
      const c = await open();
      await mark(c.id, { pinned: true, unread: true, muted: true }).expect(409);
      expect(await row(c.id)).toMatchObject({ pinnedBy: [], mutedBy: [], markedUnread: false });
    });
  });

  describe('mute', () => {
    const audience = () => t.app.get(NotificationAudienceService);

    it('keeps the customer’s messages from ringing for that member only, and never what the bot asks of staff', async () => {
      const c = await open();
      expect((await mark(c.id, { muted: true }, noa).expect(200)).body.mutedBy).toEqual([noa.staff.id]);
      const link = conversationLink(c.id);
      expect(await audience().pushRecipients({ kind: 'whatsapp_message', concerns: [], link })).toEqual([owner.staff.id]);
      expect((await audience().pushRecipients({ kind: 'system', concerns: [], link })).sort()).toEqual([owner.staff.id, noa.staff.id].sort());
      const other = await open();
      expect(await audience().pushRecipients({ kind: 'whatsapp_message', concerns: [], link: conversationLink(other.id) })).toHaveLength(2);
      await mark(c.id, { muted: false }, noa).expect(200);
      expect(await audience().pushRecipients({ kind: 'whatsapp_message', concerns: [], link })).toHaveLength(2);
    });

    it('a device that raises its own alerts gets none of them, and the list still has them', async () => {
      const c = await open();
      await mark(c.id, { muted: true }, noa).expect(200);
      await t.app.get(NotificationsService).createWhatsAppMessage({ sender: 'דנה', preview: 'היי', conversationId: c.id });
      await t.app.get(NotificationsService).create({ title: 'הבוט קורא לצוות', message: 'm', type: 'warning', link: conversationLink(c.id) });
      const titles = async (query: string) =>
        ((await t.http().get(`/v1/notifications${query}`).set(bearer(noa)).expect(200)).body.items as { title: string }[]).map((n) => n.title).sort();
      expect(await titles('?alerting=true')).toEqual(['הבוט קורא לצוות']);
      expect(await titles('')).toEqual(['דנה', 'הבוט קורא לצוות']);
    });
  });

  it('every open app hears of a mark: a pin changes the conversation’s row in the live stream', async () => {
    const c = await open();
    const relay = t.app.get(RelayService);
    await relay.flush();
    const frames: ServerFrame[] = [];
    const client = { live: true, send: (f: ServerFrame) => void frames.push(f) };
    relay.add(client);
    try {
      await mark(c.id, { pinned: true }).expect(200);
      await relay.flush();
      const rows = frames.flatMap((f) => (f.type === 'changes' ? f.changes : [])).filter((x) => x.entity === 'conversation' && x.id === c.id);
      expect(rows.at(-1)).toMatchObject({ op: 'upsert', data: { pinnedBy: [owner.staff.id] } });

      frames.length = 0;
      await t.prisma.conversation.delete({ where: { id: c.id } });
      await relay.flush();
      const last = frames.flatMap((f) => (f.type === 'changes' ? f.changes : [])).filter((x) => x.id === c.id);
      expect(last).toEqual([{ entity: 'conversation', id: c.id, op: 'delete' }]);
    } finally {
      relay.remove(client);
    }
  });
});
