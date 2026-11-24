import {
  makeAppointment,
  makeCustomer,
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

const hoursFromNow = (h: number) =>
  new Date(Date.now() + h * 3_600_000).toISOString();

describe('Payments (e2e)', () => {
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

  const session = async (
    customerId: string,
    extra: Record<string, unknown> = {},
  ) =>
    (
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId,
          startTime: hoursFromNow(-3),
          status: 'confirmed',
          ...extra,
        })
        .expect(201)
    ).body;
  const close = (id: string, body: Record<string, unknown>, as = owner) =>
    t
      .http()
      .post(`/v1/appointments/${id}/close-session`)
      .set(bearer(as))
      .send({
        chargeWaived: false,
        payments: [],
        completesProject: false,
        ...body,
      });
  const paymentsOf = (appointmentId: string) =>
    t.prisma.payment.findMany({
      where: { appointmentId },
      orderBy: { createdAt: 'asc' },
    });

  it('records the price and the payment together, counts the earlier deposit, and completes the project', async () => {
    const customer = await makeCustomer(t);
    const appointment = await session(customer.id, {
      staffId: owner.staff.id,
      depositAmount: 300,
      depositPaid: true,
    });

    const res = await close(appointment.id, {
      finalPrice: 1800,
      payments: [{ method: 'cash', amount: 1500 }],
      completesProject: true,
    }).expect(200);

    expect(res.body.balance).toEqual({
      billed: 1800,
      paid: 1800,
      refunded: 0,
      due: 0,
      credit: 0,
    });
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({
      status: 'completed',
      finalPrice: 1800,
    });
    expect(await paymentsOf(appointment.id)).toMatchObject([
      { kind: 'deposit', amount: 300 },
      {
        kind: 'payment',
        method: 'cash',
        amount: 1500,
        status: 'verified',
        verifiedById: owner.staff.id,
      },
    ]);
    expect(
      await t.prisma.project.findUniqueOrThrow({
        where: { id: appointment.projectId },
      }),
    ).toMatchObject({
      stage: 'completed',
      completedAt: expect.any(Date),
    });
  });

  it('keeps a multi-session project open: deposit credit carries over to the next session', async () => {
    const customer = await makeCustomer(t);
    const first = await session(customer.id, {
      depositAmount: 500,
      depositPaid: true,
    });
    await t
      .http()
      .post('/v1/appointments')
      .set(bearer(owner))
      .send({
        customerId: customer.id,
        projectId: first.projectId,
        startTime: hoursFromNow(24 * 30),
        status: 'confirmed',
      })
      .expect(201);

    const res = await close(first.id, {
      finalPrice: 2000,
      payments: [{ method: 'bit', amount: 2000 }],
    }).expect(200);

    expect(res.body.balance).toMatchObject({
      billed: 2000,
      paid: 2500,
      due: 0,
      credit: 500,
    });
    expect(res.body).toMatchObject({
      depositApplication: 'first_session',
      estimatedSessions: null,
    });
    expect(
      (
        await t.prisma.project.findUniqueOrThrow({
          where: { id: first.projectId },
        })
      ).stage,
    ).toBe('in_progress');
  });

  it('refuses consultations, closed sessions, a missing price, and another artist', async () => {
    const artist = await addMember(t, owner, {
      name: 'נועה',
      email: 'noa@studio.test',
    });
    const customer = await makeCustomer(t);
    const consultation = await session(customer.id, { kind: 'consultation' });
    expect(
      (await close(consultation.id, { finalPrice: 100 }).expect(400)).body.code,
    ).toBe('consultation_not_closable');

    const open = await session(customer.id, { staffId: owner.staff.id });
    expect(
      (await close(open.id, { finalPrice: null }).expect(400)).body.code,
    ).toBe('final_price_required');
    await close(open.id, { finalPrice: 500 }, artist).expect(403);

    await close(open.id, { finalPrice: 500 }).expect(200);
    expect(
      (await close(open.id, { finalPrice: 500 }).expect(409)).body.code,
    ).toBe('session_already_closed');
  });

  it('closes a session without charge, and ignores its price in the balance', async () => {
    const customer = await makeCustomer(t);
    const appointment = await session(customer.id);
    const res = await close(appointment.id, {
      finalPrice: null,
      chargeWaived: true,
    }).expect(200);
    expect(res.body.balance).toMatchObject({ billed: 0, due: 0 });
    expect(
      await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      }),
    ).toMatchObject({
      status: 'completed',
      finalPrice: 0,
      chargeWaived: true,
    });
  });

  it('records the payments once when the same session is closed twice at the same time', async () => {
    const customer = await makeCustomer(t);
    const appointment = await session(customer.id);
    const go = () =>
      close(appointment.id, {
        finalPrice: 600,
        payments: [{ method: 'cash', amount: 600 }],
      }).then((r) => r.status);

    const statuses = await Promise.all([go(), go()]);

    expect(statuses.sort()).toEqual([200, 409]);
    expect(await paymentsOf(appointment.id)).toHaveLength(1);
  });

  it('saves nothing when any part of the close-out fails', async () => {
    const customer = await makeCustomer(t);
    const appointment = await session(customer.id);
    // A payment method outside the enum fails the whole request before anything is written;
    // a failing database write inside the transaction must roll back just the same.
    await t.prisma.$executeRawUnsafe(
      `ALTER TABLE payments ADD CONSTRAINT payments_test_fail CHECK (amount <> 700)`,
    );
    try {
      await close(appointment.id, {
        finalPrice: 700,
        payments: [{ method: 'cash', amount: 700 }],
        completesProject: true,
      }).expect(500);
    } finally {
      await t.prisma.$executeRawUnsafe(
        `ALTER TABLE payments DROP CONSTRAINT payments_test_fail`,
      );
    }
    expect(await paymentsOf(appointment.id)).toHaveLength(0);
    expect(
      (
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        })
      ).status,
    ).toBe('confirmed');
    expect(
      (
        await t.prisma.project.findUniqueOrThrow({
          where: { id: appointment.projectId },
        })
      ).completedAt,
    ).toBeNull();
  });

  it('shows the finance of a project, and 404 for a project that is not there', async () => {
    const customer = await makeCustomer(t);
    const project = await makeProject(t, customer.id, {
      title: 'שרוול',
      quoteMin: 4500,
      quoteMax: 6000,
      estimatedSessions: 3,
    });
    await makeAppointment(t, customer.id, {
      projectId: project.id,
      kind: 'session',
      status: 'completed',
      finalPrice: 2000,
    });
    await t.prisma.payment.createMany({
      data: [
        {
          projectId: project.id,
          kind: 'deposit',
          method: 'bit',
          amount: 500,
          status: 'verified',
        },
        {
          projectId: project.id,
          kind: 'payment',
          method: 'cash',
          amount: 300,
          status: 'pending_verification',
        },
      ],
    });

    const res = (
      await t
        .http()
        .get(`/v1/projects/${project.id}/finance`)
        .set(bearer(owner))
        .expect(200)
    ).body;
    expect(res).toMatchObject({
      title: 'שרוול',
      quoteMin: 4500,
      estimatedSessions: 3,
      balance: { billed: 2000, paid: 500, due: 1500, credit: 0 },
    });
    expect(res.payments).toHaveLength(2);
    await t
      .http()
      .get('/v1/projects/nope/finance')
      .set(bearer(owner))
      .expect(404);
  });
});
