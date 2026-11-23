import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { STAFF_INSTRUCTION_SECRET_MARKER } from '../src/common/ai/staff-instruction.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeMessage,
  makeProject,
} from './helpers/factories.js';
import {
  addMember,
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

    it('answers 404 for a conversation that is not there', async () => {
      await post('/conversations/nope/take-over').expect(404);
      await post('/conversations/nope/messages', { body: 'x' }).expect(404);
    });
  });

  describe('handing back to the bot', () => {
    it('stores a stamped instruction nobody sees on WhatsApp, and clears the staff call', async () => {
      const { conversation } = await open({
        status: 'escalated',
        staffCallReason: 'complaint',
      });
      await post(`/conversations/${conversation.id}/resume-bot`, {
        instruction: 'תציע יום שלישי',
        triggerTurn: false,
      }).expect(200);
      expect(await reload(conversation.id)).toMatchObject({
        status: 'bot_active',
        staffCallReason: null,
      });
      const note = await t.prisma.message.findFirstOrThrow();
      expect(note).toMatchObject({
        senderType: 'staff',
        direction: 'outbound',
      });
      expect(note.body).toContain(STAFF_INSTRUCTION_SECRET_MARKER);
      expect(note.whatsappMessageId).toMatch(/^internal_staff_/);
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

    it('runs the bot turn on resume through the turn queue, forced past the already-answered check', async () => {
      const { conversation, customer } = await open({
        status: 'staff_handling',
      });
      await post(`/conversations/${conversation.id}/resume-bot`, {
        triggerTurn: true,
      }).expect(200);
      expect(t.turnQueue.jobs).toEqual([
        {
          conversationId: conversation.id,
          customerId: customer.id,
          force: true,
        },
      ]);
    });

    it('refuses free text to a conversation where the customer never wrote', async () => {
      const { conversation } = await open({ whatsappWindowExpiresAt: null });
      const res = await post(`/conversations/${conversation.id}/messages`, {
        body: 'היי',
      }).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('resets the bot conversation (admins only)', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const { conversation } = await open({
        state: 'AWAIT_PAYMENT',
        tattooInfo: { x: 1 },
        status: 'staff_handling',
      });
      await post(
        `/conversations/${conversation.id}/reset-bot`,
        {},
        artist,
      ).expect(403);
      await post(`/conversations/${conversation.id}/reset-bot`).expect(200);
      const after = await reload(conversation.id);
      expect(after).toMatchObject({
        state: 'NEW',
        status: 'bot_active',
        tattooInfo: null,
        activeProjectId: null,
      });
      expect(after.bookingSessionStartedAt).not.toBeNull();
    });
  });

  describe('the deposit', () => {
    const pendingBooking = async () => {
      const staff = owner.staff;
      const { customer, conversation } = await open({
        state: 'AWAIT_PAYMENT',
        status: 'staff_handling',
      });
      const appointment = await makeAppointment(t, customer.id, {
        staffId: staff.id,
        status: 'pending',
        kind: 'session',
        startTime: inDays(5),
        durationMinutes: 180,
        depositAmount: 200,
        priceMin: 800,
        priceMax: 1200,
      });
      return { customer, conversation, appointment };
    };

    it('confirms the booking, records the deposit in the ledger, tells the customer and moves the conversation on', async () => {
      const { conversation, appointment } = await pendingBooking();
      await post(`/conversations/${conversation.id}/deposit/confirm`).expect(
        200,
      );

      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      ).toMatchObject({ status: 'confirmed', slotConfirmed: true });
      expect(
        await t.prisma.payment.findMany({
          where: { appointmentId: appointment.id },
        }),
      ).toMatchObject([{ kind: 'deposit', amount: 200, status: 'verified' }]);
      expect(t.whatsapp.sentText[0].body).toContain('המקדמה נקלטה בהצלחה');
      expect(t.whatsapp.sentText[0].body).toContain('₪800–1200');
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAITING_APPOINTMENT',
        status: 'bot_active',
      });
      expect(
        await t.prisma.message.findFirstOrThrow({
          where: { direction: 'outbound' },
        }),
      ).toMatchObject({ senderType: 'ai_bot' });
    });

    it('does nothing at all when the window is closed (no half-confirmed booking)', async () => {
      const { conversation, appointment } = await pendingBooking();
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { whatsappWindowExpiresAt: new Date(Date.now() - 1000) },
      });
      const res = await post(
        `/conversations/${conversation.id}/deposit/confirm`,
      ).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('pending');
      expect((await reload(conversation.id)).state).toBe('AWAIT_PAYMENT');
    });

    it('answers 404 when there is no appointment to approve', async () => {
      const { conversation } = await open({ state: 'AWAIT_PAYMENT' });
      const res = await post(
        `/conversations/${conversation.id}/deposit/confirm`,
      ).expect(404);
      expect(res.body.code).toBe('no_active_appointment');
    });

    it('asks for a new receipt and hands back to the bot without a state change', async () => {
      const { conversation } = await pendingBooking();
      await post(`/conversations/${conversation.id}/receipt/reject`).expect(
        200,
      );
      expect(t.whatsapp.sentText[0].body).toContain('האסמכתה אינה קריאה');
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAIT_PAYMENT',
        status: 'bot_active',
      });
    });

    it('confirms the booking by hand', async () => {
      const { conversation, appointment } = await pendingBooking();
      await post(`/conversations/${conversation.id}/booking/confirm`).expect(
        200,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('confirmed');
      expect((await reload(conversation.id)).state).toBe(
        'AWAITING_APPOINTMENT',
      );
      expect(t.whatsapp.sentText[0].body).toContain('התור שלך נקבע רשמית');
    });
  });

  describe('the health declaration', () => {
    it('after the declaration of a paid booking: summary, how to pay, and AWAIT_PAYMENT', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
      });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(4),
        depositAmount: 200,
        priceMin: 500,
        priceMax: 500,
      });
      await post(
        `/conversations/${conversation.id}/health-declaration/confirm`,
      ).expect(200);
      expect(t.whatsapp.sentText).toHaveLength(2);
      expect(t.whatsapp.sentText[0].body).toContain(
        'הצהרת הבריאות נקלטה בהצלחה',
      );
      expect(t.whatsapp.sentText[1].body).toContain('מקדמה על סך ₪200');
      expect(t.whatsapp.sentText[1].body).toContain('ביט 050');
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAIT_PAYMENT',
        status: 'staff_handling',
      });
      expect(
        await t.prisma.customer.findUniqueOrThrow({
          where: { id: customer.id },
        }),
      ).toMatchObject({ healthDeclarationSigned: true });
    });

    it('a free sketch is booked straight away', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
      });
      const sketch = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        kind: 'consultation',
        startTime: inDays(4),
        durationMinutes: 30,
      });
      await post(
        `/conversations/${conversation.id}/health-declaration/confirm`,
      ).expect(200);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: sketch.id },
          })
        ).status,
      ).toBe('confirmed');
      expect(t.whatsapp.sentText).toHaveLength(1);
      expect(t.whatsapp.sentText[0].body).toContain(
        'פגישת הייעוץ מאושרת ביומן',
      );
      expect(await reload(conversation.id)).toMatchObject({
        state: 'AWAITING_APPOINTMENT',
        status: 'bot_active',
      });
    });

    it('a 45-minute tattoo with no deposit is not a free sketch: only a consultation is', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
      });
      const tattoo = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        kind: 'session',
        startTime: inDays(4),
        durationMinutes: 45,
        tattooDescription: 'ייעוץ וקעקוע קטן',
      });
      await post(
        `/conversations/${conversation.id}/health-declaration/confirm`,
      ).expect(200);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: tattoo.id },
          })
        ).status,
      ).toBe('pending');
      expect(t.whatsapp.sentText).toHaveLength(2);
      expect((await reload(conversation.id)).state).toBe('AWAIT_PAYMENT');
    });

    it('alerts staff instead of failing quietly when the 24-hour window is closed', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_HEALTH_NOTICE',
        whatsappWindowExpiresAt: new Date(Date.now() - 1000),
      });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(4),
      });
      await post(
        `/conversations/${conversation.id}/health-declaration/confirm`,
      ).expect(200);
      expect(t.whatsapp.sentText).toEqual([]);
      expect(
        await t.prisma.notification.count({
          where: { title: 'הצהרת בריאות נקלטה (חלון 24 שעות סגור)' },
        }),
      ).toBe(1);
      expect((await reload(conversation.id)).state).toBe('AWAIT_PAYMENT');
    });

    it('resends the link, and says when none is configured', async () => {
      const { conversation } = await open({ state: 'AWAIT_HEALTH_NOTICE' });
      await post(
        `/conversations/${conversation.id}/health-declaration/resend`,
      ).expect(200);
      expect(t.whatsapp.sentText[0].body).toContain('https://form.test/h');
      await t.prisma.settings.updateMany({
        data: { healthDeclarationFormUrl: null },
      });
      const res = await post(
        `/conversations/${conversation.id}/health-declaration/resend`,
      ).expect(409);
      expect(res.body.code).toBe('health_declaration_url_missing');
    });
  });

  describe('a cancellation the customer asked for', () => {
    it('cancels the appointment, reopens booking and tells the customer', async () => {
      const { customer, conversation } = await open({
        state: 'AWAITING_APPOINTMENT',
        status: 'escalated',
        staffCallReason: 'cancel_request',
      });
      const appointment = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: inDays(2),
      });
      await post(
        `/conversations/${conversation.id}/cancellation/confirm`,
        {},
      ).expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      ).toMatchObject({ status: 'cancelled', cancelledBy: 'customer' });
      expect(await reload(conversation.id)).toMatchObject({
        state: 'COLLECTING_INFO',
        status: 'bot_active',
      });
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([
        'התור בוטל במערכת לבקשתך.',
      ]);
    });
  });

  describe('what the cards show', () => {
    it('summarises the appointment being priced, with the deposit read from the ledger', async () => {
      const { customer, conversation } = await open({
        state: 'AWAIT_PRICE_OFFER',
      });
      const project = await makeProject(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(3),
        priceMin: 400,
        priceMax: 600,
        depositAmount: 100,
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'bit',
          amount: 100,
          status: 'verified',
          receivedAt: new Date(),
        },
      });
      const res = await t
        .http()
        .get(`/v1/conversations/${conversation.id}/active-appointment`)
        .set(bearer(owner))
        .expect(200);
      expect(res.body.summary).toMatchObject({
        id: appointment.id,
        status: 'pending',
        priceMinIls: 400,
        priceMaxIls: 600,
        depositAmount: 100,
        depositPaid: true,
        staffName: owner.staff.name,
      });
    });

    it('answers null when there is nothing to approve', async () => {
      const { conversation } = await open();
      const res = await t
        .http()
        .get(`/v1/conversations/${conversation.id}/active-appointment`)
        .set(bearer(owner))
        .expect(200);
      expect(res.body).toEqual({ summary: null });
    });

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
        state: 'COLLECTING_INFO',
        status: 'bot_active',
      });
      expect(
        await t.prisma.stateTransition.findMany({
          where: { entityId: res.body.conversationId },
        }),
      ).toMatchObject([
        {
          from: null,
          to: 'COLLECTING_INFO',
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

    it('opens one conversation when the same customer is started twice at once', async () => {
      const customer = await makeCustomer(t, { name: 'מיכל' });
      const start = () =>
        post('/conversations/start-with-template', {
          customerId: customer.id,
          templateName: 'general_update',
        });
      const [a, b] = await Promise.all([start(), start()]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.conversationId).toBe(b.body.conversationId);
      expect(await t.prisma.conversation.count()).toBe(1);
      expect(await t.prisma.stateTransition.count()).toBe(1);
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
