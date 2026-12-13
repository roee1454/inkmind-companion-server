import { EventsService } from '../src/platform/events/events.service.js';
import type { DomainEvent } from '../src/platform/events/domain-event.js';
import { MessagesService } from '../src/domain/conversations/messages/messages.service.js';
import { NotificationsService } from '../src/domain/notifications/notifications.service.js';
import {
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Conversations (e2e)', () => {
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

  const get = (path: string) => t.http().get(`/v1${path}`).set(bearer(owner));
  const post = (path: string) => t.http().post(`/v1${path}`).set(bearer(owner));

  describe('the inbox', () => {
    it('lists the newest message first, conversations without messages last, with unread counts and the customer’s details', async () => {
      const a = await makeCustomer(t, {
        name: 'ישן',
        phone: '+972501111111',
        source: 'instagram',
      });
      const b = await makeCustomer(t, { name: null, phone: '+972502222222' });
      const c = await makeCustomer(t, { name: 'ריק' });
      const old = await makeConversation(t, a.id, {
        lastMessageAt: new Date('2026-06-01T10:00:00Z'),
        lastMessagePreview: 'היי',
        lastMessageSender: 'customer',
        state: 'COLLECTING_INFO',
        botTurnPhase: 'typing',
      });
      const fresh = await makeConversation(t, b.id, {
        lastMessageAt: new Date('2026-06-02T10:00:00Z'),
      });
      const empty = await makeConversation(t, c.id);
      await makeMessage(t, old.id, { seen: false });
      await makeMessage(t, old.id, { seen: false });
      await makeMessage(t, old.id, { seen: true });
      await makeMessage(t, old.id, {
        seen: false,
        direction: 'outbound',
        senderType: 'staff',
      });

      const { body } = await get('/conversations').expect(200);
      expect(body.map((x: { id: string }) => x.id)).toEqual([
        fresh.id,
        old.id,
        empty.id,
      ]);
      expect(body[0]).toMatchObject({
        customerName: '',
        customerPhone: '+972502222222',
        lastMessagePreview: '',
        lastMessageSender: null,
        botTurnPhase: null,
        unreadCount: 0,
      });
      expect(body[1]).toMatchObject({
        customerName: 'ישן',
        customerSource: 'instagram',
        customerId: a.id,
        state: 'COLLECTING_INFO',
        status: 'bot_active',
        lastMessagePreview: 'היי',
        lastMessageSender: 'customer',
        botTurnPhase: 'typing',
        unreadCount: 2,
      });
    });
  });

  describe('the thread', () => {
    const seedThread = async () => {
      const c = await makeCustomer(t);
      const conversation = await makeConversation(t, c.id);
      const base = new Date('2026-11-01T10:00:00Z').getTime();
      const messages = [];
      for (let i = 0; i < 7; i++)
        messages.push(
          await makeMessage(t, conversation.id, {
            body: `m${i}`,
            timestamp: new Date(base + i * 60_000),
          }),
        );
      return { conversation, messages };
    };

    it('returns the newest messages oldest first, and pages back with `before`', async () => {
      const { conversation, messages } = await seedThread();
      const first = (
        await get(`/conversations/${conversation.id}/messages?limit=3`).expect(
          200,
        )
      ).body;
      expect(first.messages.map((m: { body: string }) => m.body)).toEqual([
        'm4',
        'm5',
        'm6',
      ]);
      expect(first.hasMore).toBe(true);

      const second = (
        await get(
          `/conversations/${conversation.id}/messages?limit=3&before=${first.messages[0].id}`,
        ).expect(200)
      ).body;
      expect(second.messages.map((m: { body: string }) => m.body)).toEqual([
        'm1',
        'm2',
        'm3',
      ]);
      expect(second.hasMore).toBe(true);

      const last = (
        await get(
          `/conversations/${conversation.id}/messages?limit=3&before=${second.messages[0].id}`,
        ).expect(200)
      ).body;
      expect(last.messages.map((m: { body: string }) => m.body)).toEqual([
        'm0',
      ]);
      expect(last.hasMore).toBe(false);
      expect(messages).toHaveLength(7);
    });

    it('keeps messages with the same timestamp in a stable order while paging', async () => {
      const c = await makeCustomer(t);
      const conversation = await makeConversation(t, c.id);
      const same = new Date('2026-11-01T10:00:00Z');
      for (let i = 0; i < 5; i++)
        await makeMessage(t, conversation.id, {
          body: `t${i}`,
          timestamp: same,
        });
      const seen: string[] = [];
      let before = '';
      for (let page = 0; page < 3; page++) {
        const res = (
          await get(
            `/conversations/${conversation.id}/messages?limit=2${before ? `&before=${before}` : ''}`,
          ).expect(200)
        ).body;
        seen.unshift(...res.messages.map((m: { id: string }) => m.id));
        if (!res.hasMore) break;
        before = res.messages[0].id;
      }
      expect(new Set(seen).size).toBe(5);
    });

    it('describes a message fully: direction, sender, a signed link for its file, category, status', async () => {
      const c = await makeCustomer(t);
      const conversation = await makeConversation(t, c.id);
      await makeMessage(t, conversation.id, {
        type: 'image',
        body: null,
        mediaKey: 'media/abc.jpg',
        mediaCategory: 'inspiration',
        status: 'read',
        replyToWamid: 'wamid.0',
        seen: true,
      });
      const [message] = (
        await get(`/conversations/${conversation.id}/messages`).expect(200)
      ).body.messages;
      expect(message).toMatchObject({
        direction: 'inbound',
        senderType: 'customer',
        type: 'image',
        body: '',
        mediaUrl: 'https://storage.test/media/abc.jpg?expires=3600',
        mediaCategory: 'inspiration',
        status: 'read',
        replyToWamid: 'wamid.0',
        seen: true,
      });
    });

    it('answers 404 for an unknown conversation and 400 for a `before` that is not in it', async () => {
      const c = await makeCustomer(t);
      const conversation = await makeConversation(t, c.id);
      const other = await makeConversation(t, (await makeCustomer(t)).id);
      const foreign = await makeMessage(t, other.id);
      expect(
        (await get('/conversations/nope/messages').expect(404)).body.code,
      ).toBe('conversation_not_found');
      expect(
        (
          await get(
            `/conversations/${conversation.id}/messages?before=${foreign.id}`,
          ).expect(400)
        ).body.code,
      ).toBe('invalid_cursor');
      await get(`/conversations/${conversation.id}/messages?limit=1001`).expect(
        400,
      );
    });
  });

  describe('seen', () => {
    it('marks the customer’s messages seen and reads that conversation’s message notifications only', async () => {
      const a = await makeConversation(t, (await makeCustomer(t)).id);
      const b = await makeConversation(t, (await makeCustomer(t)).id);
      await makeMessage(t, a.id);
      await makeMessage(t, a.id);
      await makeMessage(t, b.id);
      const notifications = t.app.get(NotificationsService);
      await notifications.createWhatsAppMessage({
        sender: 'א',
        preview: 'שלום',
        conversationId: a.id,
      });
      await notifications.createWhatsAppMessage({
        sender: 'א',
        preview: 'עוד',
        conversationId: a.id,
      });
      await notifications.createWhatsAppMessage({
        sender: 'ב',
        preview: 'היי',
        conversationId: b.id,
      });
      await notifications.create({
        title: 'מערכת',
        message: 'x',
        type: 'info',
        link: `/conversations/${a.id}`,
      });

      expect(
        (await get('/conversations/unseen-count').expect(200)).body,
      ).toEqual({ count: 3 });
      expect(
        (await post(`/conversations/${a.id}/seen`).expect(200)).body,
      ).toEqual({ readNotifications: 2 });
      expect(
        (await get('/conversations/unseen-count').expect(200)).body,
      ).toEqual({ count: 1 });
      expect(
        (await get('/notifications/unread-count').expect(200)).body,
      ).toEqual({ count: 2 });
      // Repeating it changes nothing.
      expect(
        (await post(`/conversations/${a.id}/seen`).expect(200)).body,
      ).toEqual({ readNotifications: 0 });
      expect(
        (await post('/conversations/nope/seen').expect(404)).body.code,
      ).toBe('conversation_not_found');
    });

    it('does not count the studio’s own messages as unseen', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      await makeMessage(t, conversation.id, {
        direction: 'outbound',
        senderType: 'ai_bot',
        seen: false,
      });
      expect(
        (await get('/conversations/unseen-count').expect(200)).body,
      ).toEqual({ count: 0 });
    });
  });

  describe('recording a message (the single writer)', () => {
    const record = (
      conversationId: string,
      fields: Record<string, unknown> = {},
    ) =>
      t.app.get(MessagesService).record({
        conversationId,
        whatsappMessageId: `wamid.${Math.random().toString(36).slice(2)}`,
        direction: 'outbound',
        senderType: 'ai_bot',
        type: 'text',
        body: '',
        timestamp: new Date(),
        ...fields,
      });
    const line = async (id: string) => {
      const c = await t.prisma.conversation.findUniqueOrThrow({
        where: { id },
      });
      return [c.lastMessagePreview, c.lastMessageSender];
    };

    // Ported from the old app's tests/integration/conversation-preview.test.ts.
    it('shows the last message and who sent it', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      await record(conversation.id, {
        direction: 'inbound',
        senderType: 'customer',
        body: 'היי, רציתי לשאול על קעקוע',
      });
      expect(await line(conversation.id)).toEqual([
        'היי, רציתי לשאול על קעקוע',
        'customer',
      ]);
      await record(conversation.id, { body: 'היי!  אפשר\nתמונת השראה?' });
      expect(await line(conversation.id)).toEqual([
        'היי! אפשר תמונת השראה?',
        'ai_bot',
      ]);
    });

    it('names media without text, and skips instructions to the bot and reactions', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      await record(conversation.id, {
        direction: 'inbound',
        senderType: 'customer',
        type: 'image',
      });
      expect(await line(conversation.id)).toEqual(['תמונה', 'customer']);
      await record(conversation.id, {
        senderType: 'staff',
        body: 'תעבירי לשלב המקדמה',
        whatsappMessageId: 'internal_staff_1',
      });
      await record(conversation.id, {
        direction: 'inbound',
        senderType: 'customer',
        type: 'reaction',
        body: '👍',
      });
      expect(await line(conversation.id)).toEqual(['תמונה', 'customer']);
    });

    it('cuts a long message', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      await record(conversation.id, { body: 'א'.repeat(300) });
      const [preview] = await line(conversation.id);
      expect(preview).toHaveLength(140);
      expect(preview!.endsWith('…')).toBe(true);
    });

    it('stores a WhatsApp message once even when the webhook delivers it twice, and leaves the conversation alone the second time', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      const first = await record(conversation.id, {
        whatsappMessageId: 'wamid.dup',
        body: 'אחת',
      });
      await record(conversation.id, { body: 'אחרת' });
      const again = await record(conversation.id, {
        whatsappMessageId: 'wamid.dup',
        body: 'אחת',
      });
      expect(first.created).toBe(true);
      expect(again).toMatchObject({ created: false });
      expect(again.message.id).toBe(first.message.id);
      expect(
        await t.prisma.message.count({
          where: { conversationId: conversation.id },
        }),
      ).toBe(2);
      expect((await line(conversation.id))[0]).toBe('אחרת');
    });

    it('moves the conversation up the inbox only forward in time', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      const newer = new Date('2026-11-02T10:00:00Z');
      await record(conversation.id, { timestamp: newer });
      await record(conversation.id, {
        timestamp: new Date('2026-11-01T10:00:00Z'),
      });
      expect(
        (
          await t.prisma.conversation.findUniqueOrThrow({
            where: { id: conversation.id },
          })
        ).lastMessageAt,
      ).toEqual(newer);
    });

    it('announces the message and the conversation change, once', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      const seen: DomainEvent[] = [];
      const sub = t.app
        .get(EventsService)
        .stream.subscribe((e) => seen.push(e));
      const { message } = await record(conversation.id, {
        whatsappMessageId: 'wamid.ev',
      });
      await record(conversation.id, { whatsappMessageId: 'wamid.ev' });
      sub.unsubscribe();
      // data.changed (one per table written) has its own test; this one is about the domain events.
      expect(seen.filter((e) => e.type !== 'data.changed')).toEqual([
        {
          type: 'message.created',
          conversationId: conversation.id,
          messageId: message.id,
        },
        { type: 'conversation.updated', conversationId: conversation.id },
      ]);
    });

    it('names the staff member who sent a message, and announces a delivery status change', async () => {
      const conversation = await makeConversation(
        t,
        (await makeCustomer(t)).id,
      );
      const sent = await makeMessage(t, conversation.id, {
        direction: 'outbound',
        senderType: 'staff',
        senderStaffId: owner.staff.id,
        status: 'sent',
        whatsappMessageId: 'wamid.staff',
      });
      const bot = await makeMessage(t, conversation.id, {
        direction: 'outbound',
        senderType: 'ai_bot',
      });
      const { body } = await get(
        `/conversations/${conversation.id}/messages`,
      ).expect(200);
      const byId = new Map(body.messages.map((m: { id: string }) => [m.id, m]));
      expect(byId.get(sent.id)).toMatchObject({
        senderStaffId: owner.staff.id,
        senderStaffName: owner.staff.name,
      });
      expect(byId.get(bot.id)).toMatchObject({
        senderStaffId: null,
        senderStaffName: null,
      });

      const seen: DomainEvent[] = [];
      const sub = t.app
        .get(EventsService)
        .stream.subscribe((e) => seen.push(e));
      await t.app
        .get(MessagesService)
        .recordDeliveryStatus('wamid.staff', { status: 'read' });
      sub.unsubscribe();
      expect(seen).toContainEqual({
        type: 'message.updated',
        conversationId: conversation.id,
        messageId: sent.id,
      });
    });
  });
});
