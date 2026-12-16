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

  const clean = (phone: string, extra: object = {}) =>
    form(phone, { 'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?': [], ...extra });

  it('stores a clean declaration on the customer and the booking, and leaves the customer messages to the engine', async () => {
    const { customer, appt, conv } = await waiting('AWAIT_HEALTH_NOTICE');
    const res = await submit(
      clean('050-123-4567', { formUrl: 'https://forms.example/h' }),
    ).expect(200);
    expect(res.body).toEqual({
      ok: true,
      customerId: customer.id,
      appointmentId: appt.id,
      conversationId: conv.id,
      flagged: false,
    });
    expect(
      await t.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } }),
    ).toMatchObject({
      healthDeclarationSigned: true,
      healthDeclarationUrl: 'https://forms.example/h',
    });
    expect(
      await t.prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }),
    ).toMatchObject({ healthDeclarationSigned: true, status: 'pending' });
    // The old flow moved the conversation and sent its own texts; the engine's health form does that now (H1-H10).
    expect((await reload(conv.id)).state).toBe('AWAIT_HEALTH_NOTICE');
    expect(t.whatsapp.sentText).toEqual([]);
  });

  it('a flagged declaration is stored, but the customer is not signed until staff approve it (B-03)', async () => {
    const { customer } = await waiting('AWAIT_HEALTH_NOTICE');
    const res = await submit(form('0501234567')).expect(200);
    expect(res.body.flagged).toBe(true);
    const saved = await t.prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(saved.healthDeclarationSigned).toBe(false);
    expect(saved.medicalNotes).toContain('סוכרת, אסתמה');
  });

  it('creates the customer when the phone is not in the system, with the source from the survey answer', async () => {
    const res = await submit(
      clean('052-811-4746', { 'איך שמעת עלינו?': 'באינסטגרם' }),
    ).expect(200);
    expect(res.body).toMatchObject({ appointmentId: null, conversationId: null });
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
});
