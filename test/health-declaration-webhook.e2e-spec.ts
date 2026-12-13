import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { inDays } from './helpers/dates.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';

/** health-declaration.test.ts (the processing half) and the old webhook route. */
describe('Health declaration webhook (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.google.reset();
    await bootstrapOwner(t);
    await t.app
      .get(SettingsService)
      .update({ paymentInstructions: 'ביט 050-1234567', depositAmount: 200 });
  });
  afterAll(() => t.close());

  const SECRET = 'health-secret-test';
  const submit = (body: object, secret: string | null = SECRET) => {
    const req = t.http().post('/v1/webhooks/health-declaration');
    return (secret ? req.set('x-webhook-secret', secret) : req).send(body);
  };
  const form = (phone: string, extra: object = {}) => ({
    'שם מלא': 'דנה כהן',
    'מספר טלפון נייד': phone,
    'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?': ['סוכרת', 'אסתמה'],
    'האם את בהריון או תקופת הנקה?': 'לא',
    ...extra,
  });
  const waiting = async (
    state: ConversationState,
    appointment: Parameters<typeof makeAppointment>[2] = {},
    conversation: Parameters<typeof makeConversation>[2] = {},
  ) => {
    const customer = await makeCustomer(t, {
      name: 'דנה כהן',
      phone: '+972501234567',
    });
    const project = await makeProject(t, customer.id);
    const staff = await t.prisma.staff.findFirstOrThrow();
    const appt = await makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: staff.id,
      status: 'pending',
      startTime: inDays(6),
      durationMinutes: 180,
      depositAmount: 200,
      priceMin: 800,
      priceMax: 1000,
      ...appointment,
    });
    const conv = await makeConversation(t, customer.id, {
      state,
      status: 'bot_active',
      whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000),
      ...conversation,
    });
    return { customer, appt, conv };
  };
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });

  it('refuses a missing or wrong secret and accepts the other two header forms', async () => {
    await submit(form('0501234567'), null).expect(401);
    await submit(form('0501234567'), 'wrong').expect(401);
    await t
      .http()
      .post('/v1/webhooks/health-declaration')
      .set('x-health-webhook-secret', SECRET)
      .send(form('0501234567'))
      .expect(200);
    await t
      .http()
      .post('/v1/webhooks/health-declaration')
      .set('Authorization', `Bearer ${SECRET}`)
      .send(form('0501234567'))
      .expect(200);
    expect(await t.prisma.customer.count()).toBe(1);
  });

  it('answers a ping, and refuses a body with no name or phone', async () => {
    expect(
      (await t.http().get('/v1/webhooks/health-declaration').expect(200)).body,
    ).toEqual({ status: 'ok', service: 'health-declaration-webhook' });
    await submit({ 'מספר טלפון נייד': '0501234567' }).expect(400);
    await submit({ 'שם מלא': 'דנה' }).expect(400);
  });

  it('a paid booking waiting for the declaration: notes saved, summary and how to pay sent, AWAIT_PAYMENT', async () => {
    const { customer, appt, conv } = await waiting('AWAIT_HEALTH_NOTICE');
    const res = await submit(
      form('050-123-4567', { formUrl: 'https://forms.example/h' }),
    ).expect(200);
    expect(res.body).toMatchObject({
      ok: true,
      customerId: customer.id,
      appointmentId: appt.id,
      conversationId: conv.id,
      stateTransitioned: true,
      messageDelivery: {
        channel: 'whatsapp',
        type: 'free_text',
        success: true,
      },
    });
    const saved = await t.prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(saved).toMatchObject({
      healthDeclarationSigned: true,
      healthDeclarationUrl: 'https://forms.example/h',
    });
    expect(saved.medicalNotes).toContain('סוכרת, אסתמה');
    expect(
      await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }),
    ).toMatchObject({ healthDeclarationSigned: true, status: 'pending' });
    expect(await reload(conv.id)).toMatchObject({
      state: 'AWAIT_PAYMENT',
      status: 'staff_handling',
    });
    expect(t.whatsapp.sentText).toHaveLength(2);
    expect(t.whatsapp.sentText[0]!.body).toContain(
      'הצהרת הבריאות נקלטה בהצלחה',
    );
    expect(t.whatsapp.sentText[0]!.body).toContain('₪800–1000');
    expect(t.whatsapp.sentText[1]!.body).toContain('מקדמה על סך ₪200');
    expect(t.whatsapp.sentText[1]!.body).toContain('ביט 050-1234567');
    expect(
      await t.prisma.message.count({
        where: { direction: 'outbound', senderType: 'ai_bot' },
      }),
    ).toBe(2);
    expect(
      await t.prisma.notification.count({
        where: { title: 'הצהרת בריאות מולאה' },
      }),
    ).toBe(1);
  });

  it('a free sketch is booked at once, confirmed in Google, and the customer hears the consultation is set', async () => {
    const { appt, conv } = await waiting('AWAIT_HEALTH_NOTICE', {
      kind: 'consultation',
      depositAmount: 0,
      durationMinutes: 45,
    });
    await submit(form('0501234567')).expect(200);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }),
    ).toMatchObject({ status: 'confirmed', slotConfirmed: true });
    expect((await reload(conv.id)).state).toBe('AWAITING_APPOINTMENT');
    expect(t.whatsapp.sentText).toHaveLength(1);
    expect(t.whatsapp.sentText[0]!.body).toContain('פגישת הייעוץ מאושרת ביומן');
    expect(t.whatsapp.sentText[0]!.body).toContain('עד שעה');
  });

  it('a session quoted without a deposit is booked at once: no ₪0 request, no payment step', async () => {
    const { appt, conv } = await waiting('AWAIT_HEALTH_NOTICE', {
      depositAmount: 0,
    });
    await submit(form('0501234567')).expect(200);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }),
    ).toMatchObject({ status: 'confirmed', slotConfirmed: true });
    expect((await reload(conv.id)).state).toBe('AWAITING_APPOINTMENT');
    expect(t.whatsapp.sentText).toHaveLength(1);
    expect(t.whatsapp.sentText[0]!.body).toContain('התור מאושר ביומן');
    expect(t.whatsapp.sentText[0]!.body).not.toContain('₪0');
  });

  it("an unquoted session asks for the studio's deposit only when the studio requires one, never an invented amount", async () => {
    const { conv } = await waiting('AWAIT_HEALTH_NOTICE', {
      depositAmount: null,
    });
    await submit(form('0501234567')).expect(200);
    expect((await reload(conv.id)).state).toBe('AWAITING_APPOINTMENT');
    expect(t.whatsapp.sentText.map((m) => m.body).join('\n')).not.toContain(
      '₪100',
    );

    await resetDatabase(t);
    await bootstrapOwner(t);
    await t.app.get(SettingsService).update({
      paymentInstructions: 'ביט 050-1234567',
      depositRequired: true,
      depositAmount: 250,
    });
    t.whatsapp.sentText.length = 0;
    const second = await waiting('AWAIT_HEALTH_NOTICE', {
      depositAmount: null,
    });
    await submit(form('0501234567')).expect(200);
    expect((await reload(second.conv.id)).state).toBe('AWAIT_PAYMENT');
    expect(t.whatsapp.sentText[1]!.body).toContain('מקדמה על סך ₪250');
  });

  it('with the 24-hour window closed it never sends, and alerts staff instead (no error 131047)', async () => {
    const { conv } = await waiting(
      'AWAIT_HEALTH_NOTICE',
      {},
      { whatsappWindowExpiresAt: new Date(Date.now() - 1000) },
    );
    const res = await submit(form('0501234567')).expect(200);
    expect(res.body.messageDelivery).toEqual({
      channel: 'whatsapp',
      type: 'window_closed_alert',
      success: true,
    });
    expect(t.whatsapp.sentText).toEqual([]);
    expect((await reload(conv.id)).state).toBe('AWAIT_PAYMENT');
    expect(
      (
        await t.prisma.notification.findFirstOrThrow({
          where: { title: 'הצהרת בריאות נקלטה (חלון 24 שעות סגור)' },
        })
      ).link,
    ).toBe(`/conversations/${conv.id}`);
  });

  it('a window WhatsApp itself reports closed becomes the same alert', async () => {
    await waiting('AWAIT_HEALTH_NOTICE');
    t.whatsapp.failSendWith = new WhatsAppApiError(
      'Re-engagement message',
      131047,
      'x',
      400,
    );
    const res = await submit(form('0501234567')).expect(200);
    expect(res.body.messageDelivery.type).toBe('window_closed_alert');
    t.whatsapp.failSendWith = null;
  });

  it('another send failure is reported in the result and does not fail the webhook', async () => {
    await waiting('AWAIT_HEALTH_NOTICE');
    t.whatsapp.failSendWith = new WhatsAppApiError('Boom', 131000, 'x', 500);
    const res = await submit(form('0501234567')).expect(200);
    expect(res.body.messageDelivery).toMatchObject({
      type: 'free_text',
      success: false,
    });
    t.whatsapp.failSendWith = null;
  });

  it('creates the customer when the phone is not in the system, with the source from the survey answer', async () => {
    const res = await submit(
      form('052-811-4746', { 'איך שמעת עלינו?': 'באינסטגרם' }),
    ).expect(200);
    expect(res.body).toMatchObject({
      appointmentId: null,
      conversationId: null,
      stateTransitioned: false,
      messageDelivery: { channel: 'none', success: false },
    });
    expect(await t.prisma.customer.findFirstOrThrow()).toMatchObject({
      name: 'דנה כהן',
      phone: '+972528114746',
      whatsappChatId: '+972528114746',
      source: 'instagram',
      healthDeclarationSigned: true,
    });
    expect(t.whatsapp.sentText).toEqual([]);
  });

  it('finds the customer by any phone format, by name as a fallback, keeps older notes and fills only a placeholder source', async () => {
    const customer = await makeCustomer(t, {
      name: 'דנה כהן',
      phone: '+972501234567',
      medicalNotes: 'הערה ישנה',
      source: 'unknown',
    });
    await submit(form('050-123-4567', { 'איך שמעת עלינו?': 'מחבר' })).expect(
      200,
    );
    const after = await t.prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(after.medicalNotes).toMatch(/^הערה ישנה\n---\n/);
    expect(after.source).toBe('referral');
    expect(await t.prisma.customer.count()).toBe(1);
    await submit(form('0549999999')).expect(200); // other phone, same exact name: the same customer
    expect(await t.prisma.customer.count()).toBe(1);
  });

  it('a conversation that is not waiting for the declaration: customer updated, state untouched, ZERO messages, staff told', async () => {
    const { conv, customer } = await waiting('COLLECTING_INFO');
    const res = await submit(form('0501234567')).expect(200);
    expect(res.body).toMatchObject({
      stateTransitioned: false,
      messageDelivery: { channel: 'none' },
    });
    expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
    expect(t.whatsapp.sentText).toEqual([]);
    expect(
      (
        await t.prisma.customer.findUniqueOrThrow({
          where: { id: customer.id },
        })
      ).healthDeclarationSigned,
    ).toBe(true);
    expect(
      (
        await t.prisma.notification.findFirstOrThrow({
          where: { title: 'הצהרת בריאות נקלטה (ללא שינוי סטטוס)' },
        })
      ).message,
    ).toContain('COLLECTING_INFO');
  });
});
