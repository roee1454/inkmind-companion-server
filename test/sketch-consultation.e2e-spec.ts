import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { inDays } from './helpers/assistant.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/** sketch-consultation.test.ts: how a sketch consultation is quoted, told apart from a tattoo, and summarised afterwards. */
describe('Sketch consultation (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { name: 'דור' },
    });
    await t.prisma.settings.create({
      data: {
        studioName: 'Inkmind',
        timezone: 'Asia/Jerusalem',
        currency: 'ILS',
        paymentInstructions: 'ניתן לשלם בביט או בהעברה בנקאית',
        healthDeclarationFormUrl:
          'https://custom-studio.com/health-declaration',
        healthDeclarationValidityMonths: 6,
      },
    });
  });
  afterAll(() => t.close());

  const waiting = async (
    appointment: Parameters<typeof makeAppointment>[2],
    options: { signed?: boolean } = {},
  ) => {
    const customer = await makeCustomer(t, {
      name: 'דנה',
      healthDeclarationSigned: options.signed ?? false,
      healthDeclarationDate: options.signed ? new Date() : null,
    });
    const project = await makeProject(t, customer.id);
    await makeConversation(t, customer.id, {
      state: 'AWAIT_PRICE_OFFER',
      status: 'staff_handling',
      whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000),
    });
    return makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: owner.staff.id,
      status: 'pending',
      startTime: inDays(6),
      ...appointment,
    });
  };
  const quote = (id: string, body: object) =>
    t
      .http()
      .post(`/v1/appointments/${id}/price-quote`)
      .set(bearer(owner))
      .send(body);
  const sent = () => t.whatsapp.sentText.map((m) => m.body);

  it('quotes a sketch consultation with its deposit and no made-up tattoo price', async () => {
    const appointment = await waiting({
      kind: 'consultation',
      durationMinutes: 45,
    });
    await quote(appointment.id, {
      priceMinIls: 0,
      priceMaxIls: 0,
      depositAmount: 150,
    }).expect(200);

    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({
      kind: 'consultation',
      priceMin: null,
      priceMax: null,
      depositAmount: 150,
    });
    expect(sent()).toHaveLength(2);
    const [details, health] = sent();
    expect(details).toContain('פרטי פגישת הייעוץ:');
    expect(details).toContain('אצל דור');
    expect(details).toContain('מקדמה לשריון: ₪150 (תקוזז מעלות הקעקוע).');
    expect(details).not.toContain('מחיר הקעקוע:');
    expect(details).not.toContain('מחיר משוער:');
    expect(health).toContain('הצהרת בריאות קצרה');
  });

  it('keeps the standard pricing message for a tattoo', async () => {
    const appointment = await waiting({
      kind: 'session',
      durationMinutes: 180,
    });
    await quote(appointment.id, {
      priceMinIls: 800,
      priceMaxIls: 1000,
      depositAmount: 350,
    }).expect(200);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({ priceMin: 800, priceMax: 1000, depositAmount: 350 });
    expect(sent()).toHaveLength(2);
    const [details, health] = sent();
    expect(details).toContain('פרטי התור לקעקוע:');
    expect(details).toContain('מחיר משוער: ₪800–1,000.');
    expect(details).toContain('מקדמה לשריון: ₪350.');
    expect(health).toContain('הצהרת בריאות קצרה');
  });

  it('does not take a tattoo for a sketch because its description says "סקיצה", and still wants its price', async () => {
    const appointment = await waiting({
      kind: 'session',
      durationMinutes: 120,
      tattooDescription: 'קעקוע גוקו לפי סקיצה צבעונית',
    });
    await quote(appointment.id, {
      priceMinIls: 0,
      priceMaxIls: 0,
      depositAmount: 100,
    }).expect(400);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({ kind: 'session', priceMin: null });
    expect(t.whatsapp.sentText).toEqual([]);
  });

  describe('the summary after a sketch is done', () => {
    const summary = (conversationId: string) =>
      t
        .http()
        .get(`/v1/conversations/${conversationId}/active-appointment`)
        .set(bearer(owner));

    it('shows the recently completed sketch while the conversation is back at WANTS_TO_BOOK', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conversation = await makeConversation(t, customer.id, {
        state: 'WANTS_TO_BOOK',
      });
      const project = await makeProject(t, customer.id);
      const done = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        kind: 'consultation',
        status: 'completed',
        slotConfirmed: true,
        tattooDescription: 'סקיצה של שושנים על הכתף',
        durationMinutes: 45,
        depositAmount: 150,
        startTime: inDays(-3),
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          appointmentId: done.id,
          kind: 'deposit',
          method: 'bit',
          amount: 150,
          status: 'verified',
        },
      });

      const { body } = await summary(conversation.id).expect(200);
      expect(body.summary).toMatchObject({
        id: done.id,
        kind: 'consultation',
        status: 'completed',
        tattooDescription: 'סקיצה של שושנים על הכתף',
        staffName: 'דור',
        durationMinutes: 45,
        depositAmount: 150,
        depositPaid: true,
        slotConfirmed: true,
      });
    });

    it('shows nothing for a conversation that is not asking to book again', async () => {
      const customer = await makeCustomer(t);
      const conversation = await makeConversation(t, customer.id, {
        state: 'COLLECTING_INFO',
      });
      await makeAppointment(t, customer.id, {
        kind: 'consultation',
        status: 'completed',
        startTime: inDays(-3),
      });
      expect(
        (await summary(conversation.id).expect(200)).body.summary,
      ).toBeNull();
    });
  });
});
