import { createHmac } from 'node:crypto';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { BotTurnScheduler } from '../src/domain/conversations/turns/registry.service.js';
import {
  makeConversation,
  makeCustomer,
  makeAppointment,
} from './helpers/factories.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
const PHONE = '972501234567';

const signed = (body: object) => {
  const raw = JSON.stringify(body);
  return {
    raw,
    signature: `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`,
  };
};

const envelope = (value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value }] }],
});

const inboundText = (id: string, body: string, from = PHONE, name = 'Jane') =>
  envelope({
    contacts: [{ profile: { name }, wa_id: from }],
    messages: [
      { from, id, timestamp: '1783000000', type: 'text', text: { body } },
    ],
  });

describe('WhatsApp webhook (e2e)', () => {
  let t: TestApp;
  let scheduler: BotTurnScheduler;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
    scheduler = t.app.get(BotTurnScheduler);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ aiEnabled: true });
  });
  afterAll(() => t.close());

  const post = async (body: object, expectStatus = 200) => {
    const { raw, signature } = signed(body);
    return t
      .http()
      .post('/v1/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature)
      .send(raw)
      .expect(expectStatus);
  };
  const conversationOf = async () =>
    t.prisma.conversation.findFirstOrThrow({ include: { customer: true } });
  /** Fires the pending debounced bot turn now instead of waiting ten seconds. */
  const flushTurn = async (conversationId: string) => {
    scheduler.cancelAndRunNow(conversationId, () => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
  };

  describe('verification handshake', () => {
    it('echoes the challenge when the token matches', async () => {
      const res = await t
        .http()
        .get('/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'verify-test',
          'hub.challenge': 'abc123',
        })
        .expect(200);
      expect(res.text).toBe('abc123');
    });

    it('refuses a wrong token and a wrong mode', async () => {
      await t
        .http()
        .get('/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'nope',
          'hub.challenge': 'x',
        })
        .expect(403);
      await t
        .http()
        .get('/v1/webhooks/whatsapp')
        .query({
          'hub.mode': 'other',
          'hub.verify_token': 'verify-test',
          'hub.challenge': 'x',
        })
        .expect(403);
    });
  });

  describe('signature', () => {
    it('rejects a missing or wrong signature, stores nothing and logs the rejection', async () => {
      const raw = JSON.stringify(inboundText('wamid.A', 'שלום'));
      await t
        .http()
        .post('/v1/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .send(raw)
        .expect(403);
      await t
        .http()
        .post('/v1/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', 'sha256=deadbeef')
        .send(raw)
        .expect(403);
      expect(await t.prisma.message.count()).toBe(0);
      expect(
        await t.prisma.whatsappErrorLog.count({
          where: { source: 'webhook_signature' },
        }),
      ).toBe(2);
    });

    it('answers 400 for a signed body that is not JSON', async () => {
      const raw = 'not json';
      const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
      await t
        .http()
        .post('/v1/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', signature)
        .send(raw)
        .expect(400);
    });
  });

  describe('a first message', () => {
    it('creates the customer and conversation, stores the message and waits for more before the bot answers', async () => {
      await post(
        inboundText('wamid.A', 'היי, קוראים לי דנה כהן ואני רוצה קעקוע'),
      );

      const conversation = await conversationOf();
      expect(conversation.customer).toMatchObject({
        phone: `+${PHONE}`,
        name: 'Jane',
        whatsappChatId: `+${PHONE}`,
      });
      expect(conversation).toMatchObject({
        state: 'NEW',
        status: 'bot_active',
        botTurnPhase: 'cooldown',
      });
      expect(conversation.whatsappWindowExpiresAt).not.toBeNull();
      expect(await t.prisma.message.findMany()).toMatchObject([
        {
          whatsappMessageId: 'wamid.A',
          direction: 'inbound',
          senderType: 'customer',
          type: 'text',
          status: 'delivered',
          seen: false,
        },
      ]);
      expect(conversation.lastMessagePreview).toContain('קוראים לי דנה');
      expect(
        await t.prisma.notification.count({
          where: { kind: 'whatsapp_message' },
        }),
      ).toBe(1);
      expect(t.turnQueue.jobs).toHaveLength(0);

      await flushTurn(conversation.id);
      expect(t.turnQueue.jobs).toEqual([
        {
          conversationId: conversation.id,
          customerId: conversation.customerId,
        },
      ]);
      expect(t.whatsapp.typing).toEqual(['wamid.A']);
      expect((await conversationOf()).botTurnPhase).toBe('typing');
    });

    it('handles a redelivered event once: one message, one notification', async () => {
      await post(inboundText('wamid.A', 'שלום'));
      await post(inboundText('wamid.A', 'שלום'));
      expect(await t.prisma.message.count()).toBe(1);
      expect(
        await t.prisma.notification.count({
          where: { kind: 'whatsapp_message' },
        }),
      ).toBe(1);
    });

    it('does not create two customers when two messages for a new number arrive together', async () => {
      await Promise.all([
        post(inboundText('wamid.A', 'א')),
        post(inboundText('wamid.B', 'ב')),
      ]);
      expect(await t.prisma.customer.count()).toBe(1);
      expect(await t.prisma.conversation.count()).toBe(1);
      expect(await t.prisma.message.count()).toBe(2);
    });

    it('puts the conversation with staff when the AI is off', async () => {
      await t.app.get(SettingsService).update({ aiEnabled: false });
      await post(inboundText('wamid.A', 'שלום'));
      const conversation = await conversationOf();
      expect(conversation.status).toBe('staff_handling');
      await flushTurn(conversation.id);
      expect(t.turnQueue.jobs).toHaveLength(0);
    });

    it('ignores a reaction completely', async () => {
      await post(
        envelope({
          messages: [
            {
              from: PHONE,
              id: 'wamid.R',
              timestamp: '1783000000',
              type: 'reaction',
              reaction: { message_id: 'wamid.X', emoji: '👍' },
            },
          ],
        }),
      );
      expect(await t.prisma.message.count()).toBe(0);
      expect(await t.prisma.customer.count()).toBe(0);
    });

    it('records the acquisition source from an ad referral and keeps a known name', async () => {
      const customer = await makeCustomer(t, {
        phone: `+${PHONE}`,
        name: 'דנה',
      });
      await post(
        envelope({
          contacts: [{ profile: { name: 'Other' }, wa_id: PHONE }],
          messages: [
            {
              from: PHONE,
              id: 'wamid.A',
              timestamp: '1783000000',
              type: 'text',
              text: { body: 'שלום' },
              referral: {
                source_url: 'https://instagram.com/p/abc',
                source_type: 'ad',
              },
            },
          ],
        }),
      );
      const after = await t.prisma.customer.findUniqueOrThrow({
        where: { id: customer.id },
      });
      expect(after.name).toBe('דנה');
      expect(after.source).toBe('instagram');
    });

    it("learns a name from 'קוראים לי' but never a studio member's name", async () => {
      const staff = await t.prisma.staff.findFirstOrThrow();
      await post(
        envelope({
          messages: [
            {
              from: PHONE,
              id: 'wamid.A',
              timestamp: '1783000000',
              type: 'text',
              text: { body: `קוראים לי ${staff.name.split(' ')[0]}` },
            },
          ],
        }),
      );
      expect((await conversationOf()).customer.name).toBe('');
      await post(
        envelope({
          messages: [
            {
              from: PHONE,
              id: 'wamid.B',
              timestamp: '1783000001',
              type: 'text',
              text: { body: 'קוראים לי מיכל' },
            },
          ],
        }),
      );
      expect((await conversationOf()).customer.name).toBe('מיכל');
    });
  });

  describe('when staff has to act', () => {
    it('hands a conversation waiting for a price to staff and schedules no bot turn', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        state: 'AWAIT_PRICE_OFFER',
      });
      await post(inboundText('wamid.A', 'כמה זה עולה?'));
      expect((await conversationOf()).status).toBe('staff_handling');
      await flushTurn(conv.id);
      expect(t.turnQueue.jobs).toHaveLength(0);
    });

    it('stays quiet when staff already took the conversation over', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        status: 'staff_handling',
        lastMessageAt: new Date(),
      });
      await post(inboundText('wamid.A', 'שלום'));
      await flushTurn(conv.id);
      expect(t.turnQueue.jobs).toHaveLength(0);
    });

    it('hands a takeover nobody touched for a day back to the bot', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        status: 'staff_handling',
        lastMessageAt: new Date(Date.now() - 30 * 3_600_000),
      });
      await post(inboundText('wamid.A', 'שלום'));
      expect(
        (
          await t.prisma.conversation.findUniqueOrThrow({
            where: { id: conv.id },
          })
        ).status,
      ).toBe('bot_active');
      await flushTurn(conv.id);
      expect(t.turnQueue.jobs).toHaveLength(1);
    });
  });

  describe('a customer writing again after a finished booking', () => {
    it('starts over through the state machine and detaches the finished project', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        state: 'COMPLETED',
        tattooInfo: { x: 1 },
      });
      await post(inboundText('wamid.A', 'היי שוב'));
      const after = await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conv.id },
      });
      expect(after.state).toBe('NEW');
      expect(after.tattooInfo).toBeNull();
      expect(
        await t.prisma.stateTransition.findMany({
          where: { entityId: conv.id },
        }),
      ).toMatchObject([
        {
          from: 'COMPLETED',
          to: 'NEW',
          actor: 'customer',
          reason: 'inbound_after_completed',
        },
      ]);
    });

    it('starts the new booking session no later than the first message, so the whole burst belongs to it', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        state: 'COMPLETED',
      });
      const sentAt = Math.floor(Date.now() / 1000) - 2;
      const at = (id: string, body: string, seconds: number) =>
        envelope({
          messages: [
            {
              from: PHONE,
              id,
              timestamp: String(seconds),
              type: 'text',
              text: { body },
            },
          ],
        });
      await post(at('wamid.A', 'היי, אני רוצה עכשיו שרוול מלא', sentAt));
      await post(at('wamid.B', 'מתי יש תור פנוי?', sentAt + 1));
      const after = await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conv.id },
      });
      const first = await t.prisma.message.findUniqueOrThrow({
        where: { whatsappMessageId: 'wamid.A' },
      });
      expect(after.bookingSessionStartedAt).not.toBeNull();
      expect(after.bookingSessionStartedAt!.getTime()).toBeLessThanOrEqual(
        first.timestamp.getTime(),
      );
    });

    it('moves nothing while the customer still has an upcoming appointment', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        state: 'AWAITING_APPOINTMENT',
      });
      await makeAppointment(t, customer.id, {
        status: 'confirmed',
        startTime: new Date(Date.now() + 5 * 86_400_000),
      });
      await post(inboundText('wamid.A', 'שלום'));
      expect(
        (
          await t.prisma.conversation.findUniqueOrThrow({
            where: { id: conv.id },
          })
        ).state,
      ).toBe('AWAITING_APPOINTMENT');
    });
  });

  describe('media', () => {
    const imageEvent = (id: string, caption = '') =>
      envelope({
        messages: [
          {
            from: PHONE,
            id,
            timestamp: '1783000000',
            type: 'image',
            image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption },
          },
        ],
      });

    it('stores the file once, classifies it and files it as an inspiration image of the current appointment', async () => {
      t.whatsapp.media.set('MEDIA1', {
        mime: 'image/jpeg',
        bytes: Buffer.from('jpegbytes'),
      });
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      await makeConversation(t, customer.id, { state: 'COLLECTING_INFO' });
      const appointment = await makeAppointment(t, customer.id, {
        status: 'pending',
        startTime: new Date(Date.now() + 3 * 86_400_000),
      });

      await post(imageEvent('wamid.IMG'));

      const message = await t.prisma.message.findFirstOrThrow();
      expect(message).toMatchObject({
        type: 'image',
        mediaCategory: 'inspiration',
        mediaKey: 'messages/wamid.IMG/MEDIA1.jpg',
        appointmentId: appointment.id,
      });
      expect(
        t.storage.objects.get('messages/wamid.IMG/MEDIA1.jpg')?.body.toString(),
      ).toBe('jpegbytes');
      const after = await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      });
      expect(after.referenceImages).toEqual([
        `/v1/messages/${message.id}/media`,
      ]);
    });

    it('files media sent while waiting for the deposit as the payment receipt', async () => {
      t.whatsapp.media.set('MEDIA1', {
        mime: 'image/jpeg',
        bytes: Buffer.from('x'),
      });
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      await makeConversation(t, customer.id, { state: 'AWAIT_PAYMENT' });
      const appointment = await makeAppointment(t, customer.id, {
        status: 'pending',
        startTime: new Date(Date.now() + 3 * 86_400_000),
      });
      await post(imageEvent('wamid.IMG'));
      const message = await t.prisma.message.findFirstOrThrow();
      expect(message.mediaCategory).toBe('verification');
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).paymentReceiptUrl,
      ).toBe(`/v1/messages/${message.id}/media`);
    });

    it('keeps the message and notes the failure when the download fails', async () => {
      t.whatsapp.failMediaDownload = true;
      await post(imageEvent('wamid.IMG', 'תראו'));
      expect(await t.prisma.message.findFirstOrThrow()).toMatchObject({
        body: 'תראו',
        mediaKey: null,
        errorDetail: 'Media download failed: boom',
      });
    });
  });

  describe('delivery statuses', () => {
    const status = (id: string, value: string, errors?: unknown[]) =>
      envelope({
        statuses: [
          {
            id,
            status: value,
            timestamp: '1783000100',
            recipient_id: PHONE,
            ...(errors ? { errors } : {}),
          },
        ],
      });

    const outbound = async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id);
      return t.prisma.message.create({
        data: {
          conversationId: conv.id,
          whatsappMessageId: 'wamid.OUT',
          direction: 'outbound',
          senderType: 'ai_bot',
          type: 'text',
          body: 'x',
          status: 'sent',
          timestamp: new Date(),
        },
      });
    };

    it('only moves a status forward, so a late "delivered" never undoes "read"', async () => {
      const message = await outbound();
      await post(status('wamid.OUT', 'read'));
      await post(status('wamid.OUT', 'delivered'));
      expect(
        (
          await t.prisma.message.findUniqueOrThrow({
            where: { id: message.id },
          })
        ).status,
      ).toBe('read');
    });

    it('records a failure with its error and lets it outrank everything', async () => {
      const message = await outbound();
      await post(status('wamid.OUT', 'read'));
      await post(
        status('wamid.OUT', 'failed', [
          {
            code: 131047,
            title: 'Re-engagement message',
            message: 'window closed',
          },
        ]),
      );
      expect(
        await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } }),
      ).toMatchObject({
        status: 'failed',
        errorDetail: '131047 — Re-engagement message — window closed',
      });
    });

    it('ignores a status for a message it never stored, and statuses it cannot represent', async () => {
      await post(status('wamid.UNKNOWN', 'delivered'));
      const message = await outbound();
      await post(status('wamid.OUT', 'deleted'));
      expect(
        (
          await t.prisma.message.findUniqueOrThrow({
            where: { id: message.id },
          })
        ).status,
      ).toBe('sent');
    });
  });

  describe('the stable media link', () => {
    it('redirects a signed-in member to a time-limited link, and answers 404 without a file', async () => {
      t.whatsapp.media.set('MEDIA1', {
        mime: 'image/jpeg',
        bytes: Buffer.from('x'),
      });
      await post(
        envelope({
          messages: [
            {
              from: PHONE,
              id: 'wamid.IMG',
              timestamp: '1783000000',
              type: 'image',
              image: { id: 'MEDIA1', mime_type: 'image/jpeg' },
            },
          ],
        }),
      );
      await post(inboundText('wamid.TXT', 'שלום'));
      const [image, text] = await t.prisma.message.findMany({
        orderBy: { createdAt: 'asc' },
      });

      const res = await t
        .http()
        .get(`/v1/messages/${image.id}/media`)
        .set(bearer(owner))
        .expect(302);
      expect(res.headers.location).toContain('messages/wamid.IMG/MEDIA1.jpg');
      await t
        .http()
        .get(`/v1/messages/${text.id}/media`)
        .set(bearer(owner))
        .expect(404);
      await t.http().get(`/v1/messages/${image.id}/media`).expect(401);
    });
  });
});
