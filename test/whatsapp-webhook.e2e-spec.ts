import { createHmac } from 'node:crypto';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { BotTurnScheduler } from '../src/domain/conversations/turns/registry.service.js';
import { MediaRetryWorker } from '../src/flows/whatsapp-webhook/media/media-retry.worker.js';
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
/** Meta's time of sending: now, so the 24-hour window counted from it is open (BC-078). */
const NOW_S = () => String(Math.floor(Date.now() / 1000));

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
      { from, id, timestamp: NOW_S(), type: 'text', text: { body } },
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
    await t.app.get(SettingsService).update({ botLevel: 'free', botScheduleMode: 'always_on' });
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
  /** Fires the pending debounced bot turn now instead of waiting ten seconds, and waits for it to end. */
  const flushTurn = async (conversationId: string) => {
    scheduler.cancelAndRunNow(conversationId, () => {});
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const c = await t.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!c?.botTurnPhase) return;
    }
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
      expect(t.whatsapp.typing).toEqual([]);

      await flushTurn(conversation.id);
      expect(t.whatsapp.typing).toEqual(['wamid.A']);
      expect((await conversationOf()).botTurnPhase).toBeNull();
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

    it('puts the conversation with staff when the bot is off', async () => {
      await t.app.get(SettingsService).update({ botLevel: 'off' });
      await post(inboundText('wamid.A', 'שלום'));
      const conversation = await conversationOf();
      expect(conversation).toMatchObject({ status: 'staff_handling', control: 'staff', botTurnPhase: null });
      await flushTurn(conversation.id);
      expect(t.whatsapp.typing).toEqual([]);
    });

    it('ignores a reaction from someone it never talked to', async () => {
      await post(
        envelope({
          messages: [
            {
              from: PHONE,
              id: 'wamid.R',
              timestamp: NOW_S(),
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
              timestamp: NOW_S(),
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
              timestamp: NOW_S(),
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
              timestamp: String(Number(NOW_S()) + 1),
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
    it('stays quiet when staff already took the conversation over', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        status: 'staff_handling',
        control: 'staff',
        lastMessageAt: new Date(),
      });
      await post(inboundText('wamid.A', 'שלום'));
      await flushTurn(conv.id);
      expect(t.whatsapp.typing).toEqual([]);
    });

    it('keeps a takeover with staff however old it is (B-61)', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, {
        status: 'staff_handling',
        control: 'staff',
        lastMessageAt: new Date(Date.now() - 30 * 3_600_000),
      });
      await post(inboundText('wamid.A', 'שלום'));
      expect(
        await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } }),
      ).toMatchObject({ status: 'staff_handling', control: 'staff' });
      await flushTurn(conv.id);
      expect(t.whatsapp.typing).toEqual([]);
    });
  });

  describe('a blocked customer (B-60)', () => {
    it('keeps the message, tells nobody and does not answer', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, { control: 'blocked', lastMessageAt: new Date() });
      await post(inboundText('wamid.A', 'שלום'));
      expect(await t.prisma.message.count()).toBe(1);
      expect(await t.prisma.notification.count({ where: { kind: 'whatsapp_message' } })).toBe(0);
      await flushTurn(conv.id);
      expect(t.whatsapp.typing).toEqual([]);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('blocked');
    });
  });

  describe('media', () => {
    const imageEvent = (id: string, caption = '') =>
      envelope({
        messages: [
          {
            from: PHONE,
            id,
            timestamp: NOW_S(),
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
      await makeConversation(t, customer.id);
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

    it('files media with a receipt caption as the payment receipt', async () => {
      t.whatsapp.media.set('MEDIA1', {
        mime: 'image/jpeg',
        bytes: Buffer.from('x'),
      });
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      await makeConversation(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        status: 'pending',
        startTime: new Date(Date.now() + 3 * 86_400_000),
      });
      await post(imageEvent('wamid.IMG', 'העברתי את המקדמה'));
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
      // BC-071: fetched again later instead of lost; the retry files it like a file that arrived at once.
      expect(t.mediaRetry.jobs).toHaveLength(1);
      const customer = await t.prisma.customer.findFirstOrThrow();
      const appointment = await makeAppointment(t, customer.id, {
        status: 'pending',
        startTime: new Date(Date.now() + 3 * 86_400_000),
      });
      const worker = t.app.get(MediaRetryWorker);
      await expect(worker.process({ data: t.mediaRetry.jobs[0]! })).rejects.toThrow('boom');
      t.whatsapp.failMediaDownload = false;
      t.whatsapp.media.set('MEDIA1', { mime: 'image/jpeg', bytes: Buffer.from('late') });
      await worker.process({ data: t.mediaRetry.jobs[0]! });
      const message = await t.prisma.message.findFirstOrThrow();
      expect(message).toMatchObject({ mediaKey: 'messages/wamid.IMG/MEDIA1.jpg', mediaMime: 'image/jpeg', errorDetail: null });
      expect(t.storage.objects.get('messages/wamid.IMG/MEDIA1.jpg')?.body.toString()).toBe('late');
      expect((await t.prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).referenceImages).toEqual([
        `/v1/messages/${message.id}/media`,
      ]);
      // A job that runs again after the file is in does nothing.
      await worker.process({ data: t.mediaRetry.jobs[0]! });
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
              timestamp: NOW_S(),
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
