import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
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

describe('Appointment actions (e2e)', () => {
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
        healthDeclarationFormUrl: 'https://form.test/h',
      },
    });
  });
  afterAll(() => t.close());

  const booking = async (
    options: {
      signed?: boolean;
      state?: string;
      kind?: 'session' | 'consultation';
      window?: Date;
    } = {},
  ) => {
    const customer = await makeCustomer(t, {
      name: 'דנה',
      healthDeclarationSigned: options.signed ?? false,
      healthDeclarationDate: options.signed ? new Date() : null,
    });
    const project = await makeProject(t, customer.id);
    const conversation = await makeConversation(t, customer.id, {
      state: (options.state ?? 'AWAIT_PRICE_OFFER') as never,
      status: 'staff_handling',
      whatsappWindowExpiresAt:
        options.window ?? new Date(Date.now() + 3_600_000),
    });
    const appointment = await makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: owner.staff.id,
      status: 'pending',
      kind: options.kind ?? 'session',
      startTime: inDays(6),
      durationMinutes: options.kind === 'consultation' ? 30 : 180,
    });
    return { customer, project, conversation, appointment };
  };
  const quote = (id: string, body: object) =>
    t
      .http()
      .post(`/v1/appointments/${id}/price-quote`)
      .set(bearer(owner))
      .send(body);
  const body = {
    priceMinIls: 800,
    priceMaxIls: 1200,
    depositAmount: 200,
    estimatedSessions: 2,
  };

  it('prices the appointment, sends the quote and payment steps, records it on the project and waits for the deposit', async () => {
    const { appointment, project, conversation } = await booking({
      signed: true,
    });
    await quote(appointment.id, body).expect(200);

    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({ priceMin: 800, priceMax: 1200, depositAmount: 200 });
    // The hold's 48-hour expiry counts from the quote, not from the hold.
    expect(
      (
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        })
      ).quotedAt,
    ).not.toBeNull();
    expect(t.whatsapp.sentText.length).toBeGreaterThanOrEqual(1);
    expect(t.whatsapp.sentText.map((m) => m.body).join(' ')).toContain('800');
    const after = await t.prisma.project.findUniqueOrThrow({
      where: { id: project.id },
    });
    expect(after).toMatchObject({
      quoteMin: 800,
      quoteMax: 1200,
      estimatedSessions: 2,
      stage: 'quoted',
    });
    expect(after.quoteSentAt).not.toBeNull();
    expect(
      await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      }),
    ).toMatchObject({
      state: 'AWAIT_PAYMENT',
      status: 'staff_handling',
      activeProjectId: project.id,
    });
  });

  it('sends the health declaration link first when the customer has no valid declaration', async () => {
    const { appointment, conversation } = await booking({ signed: false });
    await quote(appointment.id, body).expect(200);
    expect(t.whatsapp.sentText.map((m) => m.body).join('\n')).toContain(
      'https://form.test/h',
    );
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).state,
    ).toBe('AWAIT_HEALTH_NOTICE');
  });

  it('books a free consultation for a customer with a valid declaration, without recording a price quote', async () => {
    const { appointment, project, conversation } = await booking({
      signed: true,
      kind: 'consultation',
    });
    await quote(appointment.id, {
      priceMinIls: 0,
      priceMaxIls: 0,
      depositAmount: 0,
    }).expect(200);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({
      status: 'confirmed',
      slotConfirmed: true,
      priceMin: null,
    });
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).state,
    ).toBe('AWAITING_APPOINTMENT');
    expect(
      (await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } }))
        .quoteSentAt,
    ).toBeNull();
  });

  it('books a session quoted without a deposit: no payment step, no ₪0', async () => {
    const { appointment, conversation } = await booking({ signed: true });
    await quote(appointment.id, { ...body, depositAmount: 0 }).expect(200);
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({ status: 'confirmed', slotConfirmed: true });
    expect(
      await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      }),
    ).toMatchObject({ state: 'AWAITING_APPOINTMENT', status: 'bot_active' });
    const sent = t.whatsapp.sentText.map((m) => m.body).join('\n');
    expect(sent).toContain('נקבע ביומן');
    expect(sent).not.toContain('₪0');
    expect(sent).not.toContain('צילום מסך של האסמכתה');
  });

  describe('refuses before saving or sending anything', () => {
    const nothingHappened = async (appointmentId: string) => {
      expect(t.whatsapp.sentText).toHaveLength(0);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointmentId },
        }),
      ).toMatchObject({ priceMin: null, quotedAt: null });
    };

    it('when the 24-hour window is closed', async () => {
      const { appointment } = await booking({
        window: new Date(Date.now() - 1000),
      });
      const res = await quote(appointment.id, body).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
      await nothingHappened(appointment.id);
    });

    it('when a tattoo has no price range', async () => {
      const { appointment } = await booking({ signed: true });
      const res = await quote(appointment.id, {
        priceMinIls: 0,
        priceMaxIls: 0,
        depositAmount: 100,
      }).expect(400);
      expect(res.body.code).toBe('price_range_required');
      await nothingHappened(appointment.id);
    });

    it('when the health declaration link is needed and not configured', async () => {
      await t.prisma.settings.updateMany({
        data: { healthDeclarationFormUrl: null },
      });
      const { appointment } = await booking({ signed: false });
      const res = await quote(appointment.id, body).expect(409);
      expect(res.body.code).toBe('health_declaration_url_missing');
      await nothingHappened(appointment.id);
    });

    it('when the appointment is already confirmed', async () => {
      const { appointment } = await booking({ signed: true });
      await t.prisma.appointment.update({
        where: { id: appointment.id },
        data: { status: 'confirmed' },
      });
      const res = await quote(appointment.id, body).expect(409);
      expect(res.body.code).toBe('appointment_already_confirmed');
    });

    it('when the new slot is taken', async () => {
      await t.prisma.staff.update({
        where: { id: owner.staff.id },
        data: {
          workHours: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            dayOfWeek,
            startTime: '09:00',
            endTime: '20:00',
          })),
        },
      });
      const { appointment, customer } = await booking({ signed: true });
      const other = await makeCustomer(t);
      const day = inDays(8, 11);
      await makeAppointment(t, other.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: day,
      });
      void customer;
      const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const res = await quote(appointment.id, {
        ...body,
        date: ymd,
        timeSlot: '11:00',
      }).expect(409);
      expect(res.body.code).toBe('quote_slot_unavailable');
      await nothingHappened(appointment.id);
    });

    it('answers 404 for an appointment that is not there', async () => {
      await quote('nope', body).expect(404);
    });
  });

  describe('confirming a slot by hand', () => {
    it('confirms the appointment and moves the waiting conversation to AWAITING_APPOINTMENT', async () => {
      const { appointment, conversation } = await booking({
        state: 'AWAIT_PAYMENT',
      });
      await t
        .http()
        .post(`/v1/appointments/${appointment.id}/confirm-slot`)
        .set(bearer(owner))
        .expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      ).toMatchObject({ status: 'confirmed', slotConfirmed: true });
      expect(
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        }),
      ).toMatchObject({ state: 'AWAITING_APPOINTMENT', status: 'bot_active' });
    });

    it('answers 404 for an appointment that is not there', async () => {
      await t
        .http()
        .post('/v1/appointments/nope/confirm-slot')
        .set(bearer(owner))
        .expect(404);
    });
  });
});
