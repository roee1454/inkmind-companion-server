import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import {
  makeAppointment,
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

const inDays = (d: number, hour = 14) => {
  const date = new Date(Date.now() + d * 86_400_000);
  date.setHours(hour, 0, 0, 0);
  return date;
};

describe('Staff conversation actions (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.settings.create({
      data: {
        studioName: 'Inkmind',
        timezone: 'Asia/Jerusalem',
        currency: 'ILS',
        paymentInstructions: 'ביט 050',
        depositAmount: 100,
        healthDeclarationFormUrl: 'https://form.test/h',
      },
    });
  });
  afterAll(() => t.close());

  const open = async (data: Parameters<typeof makeConversation>[2] = {}) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000),
      ...data,
    });
    return { customer, conversation };
  };
  const post = (path: string, body: object = {}, as = owner) =>
    t.http().post(`/v1${path}`).set(bearer(as)).send(body);
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const windowClosed = () =>
    new WhatsAppApiError('Re-engagement message', 131047, 'x', 400);

  describe('replying and taking over', () => {
    it('sends a staff message, stores it as the member and takes the conversation over', async () => {
      const { customer, conversation } = await open({ status: 'bot_active' });
      const res = await post(`/conversations/${conversation.id}/messages`, {
        body: 'היי דנה',
      }).expect(201);
      expect(res.body).toMatchObject({
        direction: 'outbound',
        senderType: 'staff',
        body: 'היי דנה',
        status: 'sent',
        seen: true,
      });
      expect(t.whatsapp.sentText).toMatchObject([
        { to: customer.phone, body: 'היי דנה' },
      ]);
      expect((await reload(conversation.id)).status).toBe('staff_handling');
      expect((await t.prisma.message.findFirstOrThrow()).senderStaffId).toBe(
        owner.staff.id,
      );
    });

    it('BC-068: a send repeated with the same clientId reaches the customer once and answers with the same message', async () => {
      const { conversation } = await open({ status: 'bot_active' });
      const clientId = '0193f9a2-7c4e-7b1a-8f00-0123456789ab';
      const [a, b] = await Promise.all([
        post(`/conversations/${conversation.id}/messages`, { body: 'היי', clientId }).expect(201),
        post(`/conversations/${conversation.id}/messages`, { body: 'היי', clientId }).expect(201),
      ]);
      const again = await post(`/conversations/${conversation.id}/messages`, { body: 'היי', clientId }).expect(201);
      expect(t.whatsapp.sentText).toHaveLength(1);
      expect(new Set([a.body.id, b.body.id, again.body.id]).size).toBe(1);
      expect(again.body.clientId).toBe(clientId);
      expect(await t.prisma.message.count()).toBe(1);
      // Without a clientId every send is its own, and a clientId must be a UUID.
      await post(`/conversations/${conversation.id}/messages`, { body: 'היי' }).expect(201);
      expect(t.whatsapp.sentText).toHaveLength(2);
      await post(`/conversations/${conversation.id}/messages`, { body: 'היי', clientId: 'x' }).expect(400);
    });

    it('explains a closed 24-hour window instead of the raw Meta error, and stores nothing', async () => {
      const { conversation } = await open();
      t.whatsapp.failSendWith = windowClosed();
      const res = await post(`/conversations/${conversation.id}/messages`, {
        body: 'x',
      }).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
      expect(await t.prisma.message.count()).toBe(0);
    });

    it('refuses an empty message and answers 502 for any other WhatsApp failure', async () => {
      const { conversation } = await open();
      const empty = await post(`/conversations/${conversation.id}/messages`, {
        body: '  ',
      }).expect(400);
      expect(empty.body.code).toBe('empty_message');
      t.whatsapp.failSendWith = new WhatsAppApiError(
        'bad number',
        100,
        'x',
        400,
      );
      const res = await post(`/conversations/${conversation.id}/messages`, {
        body: 'x',
      }).expect(502);
      expect(res.body.code).toBe('whatsapp_send_failed');
    });

    it('sends a file with its caption through Meta and keeps a copy', async () => {
      const { conversation } = await open();
      const res = await post(`/conversations/${conversation.id}/messages`, {
        body: 'הנה',
        mediaData: {
          base64: Buffer.from('png').toString('base64'),
          filename: 'a.png',
          mimeType: 'image/png',
        },
      }).expect(201);
      expect(res.body).toMatchObject({ type: 'image', body: 'הנה' });
      expect(res.body.mediaUrl).toContain('a.png');
    });

    it('takes over without a message, and stops a pending turn without changing the conversation', async () => {
      const { conversation } = await open({ status: 'bot_active' });
      await post(`/conversations/${conversation.id}/cancel-bot-turn`).expect(
        200,
      );
      expect((await reload(conversation.id)).status).toBe('bot_active');
      await post(`/conversations/${conversation.id}/take-over`).expect(200);
      expect((await reload(conversation.id)).status).toBe('staff_handling');
      expect(t.whatsapp.sentText).toHaveLength(0);
    });

    it('clears "waiting for more messages" when a turn is cancelled or staff take over', async () => {
      const cancelled = await open({
        status: 'bot_active',
        botTurnPhase: 'cooldown',
      });
      await post(
        `/conversations/${cancelled.conversation.id}/cancel-bot-turn`,
      ).expect(200);
      expect((await reload(cancelled.conversation.id)).botTurnPhase).toBeNull();

      const takenOver = await open({
        status: 'bot_active',
        botTurnPhase: 'cooldown',
      });
      await post(
        `/conversations/${takenOver.conversation.id}/take-over`,
      ).expect(200);
      expect((await reload(takenOver.conversation.id)).botTurnPhase).toBeNull();
    });

    it('answers 404 for a conversation that is not there', async () => {
      await post('/conversations/nope/take-over').expect(404);
      await post('/conversations/nope/messages', { body: 'x' }).expect(404);
    });
  });

  describe('handing back to the bot', () => {
    it('hands back and clears the staff call, with nothing sent', async () => {
      const { conversation } = await open({
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: 'complaint',
      });
      await post(`/conversations/${conversation.id}/resume-bot`, { triggerTurn: false }).expect(200);
      expect(await reload(conversation.id)).toMatchObject({
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      });
      expect(await t.prisma.message.count()).toBe(0);
      expect(t.whatsapp.sentText).toHaveLength(0);
    });

    it('refuses to run a bot turn once the 24-hour window closed', async () => {
      const { conversation } = await open({
        whatsappWindowExpiresAt: new Date(Date.now() - 1000),
      });
      const res = await post(`/conversations/${conversation.id}/resume-bot`, {
        triggerTurn: true,
      }).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
    });
  });

  describe("a message's file", () => {
    it("files a message's image as a receipt of the current appointment when staff retags it", async () => {
      const { customer, conversation } = await open();
      const appointment = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(3),
      });
      const message = await makeMessage(t, conversation.id, {
        type: 'image',
        mediaKey: 'messages/x/a.png',
        direction: 'inbound',
        senderType: 'customer',
      });
      await t
        .http()
        .patch(`/v1/conversations/messages/${message.id}/media-category`)
        .set(bearer(owner))
        .send({ category: 'verification' })
        .expect(200);
      expect(
        (
          await t.prisma.message.findUniqueOrThrow({
            where: { id: message.id },
          })
        ).mediaCategory,
      ).toBe('verification');
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).paymentReceiptUrl,
      ).toBe(`/v1/messages/${message.id}/media`);
    });
  });

  describe('templates', () => {
    it("reports whether WhatsApp is configured and lists only the studio's own approved templates", async () => {
      const status = await t
        .http()
        .get('/v1/whatsapp/connection-status')
        .set(bearer(owner))
        .expect(200);
      expect(status.body).toEqual({ configured: true });
      t.whatsapp.templates = [
        {
          id: '1',
          name: 'appointment_reminder_3d',
          language: 'he',
          category: 'UTILITY',
          status: 'APPROVED',
          components: [
            {
              type: 'BODY',
              text: 'היי {{1}}',
              example: { body_text: [['דנה']] },
            },
          ],
        },
        {
          id: '2',
          name: 'hello_world',
          language: 'en_US',
          category: 'UTILITY',
          status: 'APPROVED',
          components: [],
        },
      ];
      const res = await t
        .http()
        .get('/v1/whatsapp/templates')
        .set(bearer(owner))
        .expect(200);
      expect(res.body.hasApprovedTemplates).toBe(true);
      expect(res.body.templates).toHaveLength(1);
      expect(res.body.templates[0]).toMatchObject({
        name: 'appointment_reminder_3d',
        displayName: 'תזכורת תור (3 ימים לפני)',
        params: [{ index: 1, label: 'שם הלקוח/ה', example: 'דנה' }],
      });
    });

    it("sends a template into a conversation and stores it as the member's", async () => {
      const { conversation } = await open();
      const res = await post(`/conversations/${conversation.id}/template`, {
        templateName: 'general_update',
        parameters: ['דנה', 'עדכון'],
        renderedBody: 'היי דנה, עדכון',
      }).expect(201);
      expect(res.body).toMatchObject({
        type: 'template',
        senderType: 'staff',
        body: 'היי דנה, עדכון',
      });
      expect(t.whatsapp.sentTemplates).toMatchObject([
        {
          templateName: 'general_update',
          languageCode: 'he',
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: 'דנה' },
                { type: 'text', text: 'עדכון' },
              ],
            },
          ],
        },
      ]);
    });

    it('opens a conversation with a new number through a template, creating the customer once', async () => {
      const res = await post('/conversations/start-with-template', {
        phone: '0501112233',
        customerName: 'מיכל',
        templateName: 'general_update',
        parameters: ['מיכל'],
      }).expect(201);
      const customer = await t.prisma.customer.findUniqueOrThrow({
        where: { phone: '+972501112233' },
      });
      expect(customer.name).toBe('מיכל');
      expect(await reload(res.body.conversationId)).toMatchObject({
        customerId: customer.id,
        status: 'bot_active',
      });
      expect(
        await t.prisma.stateTransition.findMany({
          where: { entityId: res.body.conversationId },
        }),
      ).toMatchObject([
        {
          from: null,
          to: 'bot',
          actor: 'staff',
          reason: 'template_started_conversation',
        },
      ]);
      await post('/conversations/start-with-template', {
        phone: '0501112233',
        templateName: 'general_update',
      }).expect(201);
      expect(await t.prisma.customer.count()).toBe(1);
      expect(await t.prisma.conversation.count()).toBe(1);
    });

    it('never recreates a customer that was deleted since the app listed it', async () => {
      const res = await post('/conversations/start-with-template', {
        customerId: 'gone',
        phone: '0501112233',
        templateName: 'general_update',
      }).expect(404);
      expect(res.body.code).toBe('customer_not_found');
      expect(await t.prisma.customer.count()).toBe(0);
    });

    it('rejects an invalid number and a request without a customer', async () => {
      await post('/conversations/start-with-template', {
        phone: '12',
        templateName: 'x',
      }).expect(400);
      await post('/conversations/start-with-template', {
        templateName: 'x',
      }).expect(400);
    });
  });
});
