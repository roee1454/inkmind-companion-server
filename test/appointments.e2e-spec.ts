import { makeAppointment, makeCustomer } from './helpers/factories.js';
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

describe('Appointments (e2e)', () => {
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

  const book = async (body: Record<string, unknown>, as = owner) =>
    (
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(as))
        .send(body)
        .expect(201)
    ).body;
  const patch = (id: string, body: Record<string, unknown>, as = owner) =>
    t.http().patch(`/v1/appointments/${id}`).set(bearer(as)).send(body);
  const transitions = (id: string) =>
    t.prisma.stateTransition.findMany({
      where: { entity: 'appointments', entityId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

  describe('booking', () => {
    it('gives an appointment booked without a project its own new project, and logs the booking', async () => {
      const customer = await makeCustomer(t);
      const appointment = await book({
        customerId: customer.id,
        staffId: owner.staff.id,
        startTime: hoursFromNow(30),
        tattooDescription: 'שרוול יפני על הרגל',
      });

      const projects = await t.prisma.project.findMany({
        where: { customerId: customer.id },
      });
      expect(projects).toHaveLength(1);
      expect(appointment).toMatchObject({
        projectId: projects[0].id,
        kind: 'session',
        status: 'pending',
        source: 'staff_manual',
        durationMinutes: 120,
        style: 'שרוול יפני על הרגל',
      });
      expect(projects[0]).toMatchObject({
        title: 'שרוול יפני על הרגל',
        primaryStaffId: owner.staff.id,
      });
      expect(await transitions(appointment.id)).toMatchObject([
        { from: null, to: 'pending', actor: 'staff', reason: 'staff_created' },
      ]);
    });

    it('books a session by default and carries the kind alone: the response has no type', async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(30),
      });
      expect(session.kind).toBe('session');
      expect(session).not.toHaveProperty('type');

      const consultation = await book({
        customerId: customer.id,
        startTime: hoursFromNow(60),
        kind: 'consultation',
      });
      expect(consultation.kind).toBe('consultation');
    });

    it('keeps a touch-up a touch-up through a later edit, and a kind change sticks', async () => {
      const customer = await makeCustomer(t);
      const touchUp = await book({
        customerId: customer.id,
        startTime: hoursFromNow(30),
        kind: 'touch_up',
      });
      const edited = await patch(touchUp.id, { notes: 'x' }).expect(200);
      expect(edited.body.kind).toBe('touch_up');
      expect(
        (await patch(touchUp.id, { kind: 'consultation' }).expect(200)).body
          .kind,
      ).toBe('consultation');
    });

    it('keeps a follow-up session in the project of its consultation', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        startTime: hoursFromNow(-48),
        kind: 'consultation',
        status: 'completed',
      });
      const session = await book({
        customerId: customer.id,
        projectId: consultation.projectId,
        startTime: hoursFromNow(200),
      });
      expect(consultation.kind).toBe('consultation');
      expect(session.projectId).toBe(consultation.projectId);
      expect(
        await t.prisma.project.count({ where: { customerId: customer.id } }),
      ).toBe(1);
    });

    it('rejects a project that belongs to another customer', async () => {
      const owned = await makeCustomer(t);
      const intruder = await makeCustomer(t);
      const first = await book({
        customerId: owned.id,
        startTime: hoursFromNow(10),
      });
      const res = await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: intruder.id,
          projectId: first.projectId,
          startTime: hoursFromNow(20),
        })
        .expect(400);
      expect(res.body.code).toBe('project_customer_mismatch');
      expect(
        await t.prisma.project.count({ where: { customerId: intruder.id } }),
      ).toBe(0);
    });

    it('rolls the new project back when the appointment itself cannot be saved', async () => {
      const customer = await makeCustomer(t);
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: customer.id,
          staffId: 'nobody',
          startTime: hoursFromNow(10),
        })
        .expect(404);
      expect(
        await t.prisma.project.count({ where: { customerId: customer.id } }),
      ).toBe(0);
    });

    it('refuses a session created as completed without its price, and lets a consultation through', async () => {
      const customer = await makeCustomer(t);
      const res = await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: customer.id,
          startTime: hoursFromNow(-100),
          status: 'completed',
        })
        .expect(400);
      expect(res.body.code).toBe('completion_requires_final_price');
      await book({
        customerId: customer.id,
        startTime: hoursFromNow(-100),
        status: 'completed',
        kind: 'consultation',
      });
    });

    it('records a deposit for an appointment created as already paid', async () => {
      const customer = await makeCustomer(t);
      const appointment = await book({
        customerId: customer.id,
        startTime: hoursFromNow(48),
        depositAmount: 150,
        depositPaid: true,
      });
      expect(appointment.hasDeposit).toBe(true);
      expect(
        await t.prisma.payment.findMany({
          where: { appointmentId: appointment.id },
        }),
      ).toMatchObject([
        {
          kind: 'deposit',
          amount: 150,
          status: 'verified',
          projectId: appointment.projectId,
        },
      ]);
    });
  });

  describe('status changes', () => {
    it('stamps the first confirmation and keeps it when confirmed again later, logging every move', async () => {
      const customer = await makeCustomer(t);
      const { id } = await book({
        customerId: customer.id,
        startTime: hoursFromNow(72),
      });

      await patch(id, { status: 'confirmed' }).expect(200);
      const confirmed = await t.prisma.appointment.findUniqueOrThrow({
        where: { id },
      });
      expect(confirmed.confirmedAt).not.toBeNull();
      expect(confirmed.slotConfirmed).toBe(true);

      await patch(id, { status: 'pending' }).expect(200);
      await patch(id, { status: 'confirmed' }).expect(200);
      const again = await t.prisma.appointment.findUniqueOrThrow({
        where: { id },
      });
      expect(again.confirmedAt).toEqual(confirmed.confirmedAt);
      expect(
        (await transitions(id)).map((x) => `${x.from ?? ''}>${x.to}`),
      ).toEqual([
        '>pending',
        'pending>confirmed',
        'confirmed>pending',
        'pending>confirmed',
      ]);
    });

    it('records the studio as the canceller, and clears it on reinstatement', async () => {
      const customer = await makeCustomer(t);
      const { id } = await book({
        customerId: customer.id,
        startTime: hoursFromNow(72),
      });

      await patch(id, { status: 'cancelled' }).expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({
        cancelledBy: 'studio',
        cancelledAt: expect.any(Date),
      });
      await patch(id, { status: 'pending' }).expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({
        cancelledBy: null,
        cancelledAt: null,
      });
    });

    it('refuses edits that rewrite what happened', async () => {
      const customer = await makeCustomer(t);
      const done = await makeAppointment(t, customer.id, {
        status: 'completed',
        finalPrice: 500,
        kind: 'session',
      });
      const res = await patch(done.id, { status: 'cancelled' }).expect(409);
      expect(res.body.code).toBe('status_change_not_allowed');
    });

    it('does not complete a session without a price, but completes a consultation', async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(-3),
        status: 'confirmed',
      });
      const res = await patch(session.id, { status: 'completed' }).expect(400);
      expect(res.body.code).toBe('completion_requires_final_price');

      const consultation = await book({
        customerId: customer.id,
        startTime: hoursFromNow(-3),
        kind: 'consultation',
        status: 'confirmed',
      });
      await patch(consultation.id, { status: 'completed' }).expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: consultation.id },
        }),
      ).toMatchObject({
        status: 'completed',
        completedAt: expect.any(Date),
      });
    });

    it('lets an artist edit only their own or unassigned appointments', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const owners = await book({
        customerId: customer.id,
        staffId: owner.staff.id,
        startTime: hoursFromNow(48),
      });
      const unassigned = await book({
        customerId: customer.id,
        startTime: hoursFromNow(50),
      });

      const res = await patch(owners.id, { notes: 'x' }, artist).expect(403);
      expect(res.body.code).toBe('forbidden');
      await patch(unassigned.id, { notes: 'x' }, artist).expect(200);
    });
  });

  describe('rescheduling', () => {
    it('logs the old and the new time and who moved it, without changing the status', async () => {
      const customer = await makeCustomer(t);
      const appointment = await book({
        customerId: customer.id,
        startTime: hoursFromNow(72),
      });
      const newStart = hoursFromNow(120);

      const moved = (
        await patch(appointment.id, { startTime: newStart }).expect(200)
      ).body;

      expect(moved.status).toBe('pending');
      const [, reschedule] = await transitions(appointment.id);
      expect(reschedule).toMatchObject({
        from: 'pending',
        to: 'pending',
        actor: 'staff',
        reason: 'rescheduled:staff_edit',
      });
      expect(reschedule.meta).toEqual({
        from_start: appointment.startTime,
        to_start: moved.startTime,
      });
    });

    it('logs nothing extra when an update leaves the time alone', async () => {
      const customer = await makeCustomer(t);
      const appointment = await book({
        customerId: customer.id,
        startTime: hoursFromNow(72),
      });
      await patch(appointment.id, { notes: 'הערה' }).expect(200);
      expect((await transitions(appointment.id)).map((x) => x.reason)).toEqual([
        'staff_created',
      ]);
    });
  });

  describe('changing the customer', () => {
    it('moves a single-appointment project with its customer, and splits a shared one', async () => {
      const wrong = await makeCustomer(t);
      const right = await makeCustomer(t);
      const lone = await book({
        customerId: wrong.id,
        startTime: hoursFromNow(10),
      });

      const moved = (await patch(lone.id, { customerId: right.id }).expect(200))
        .body;
      expect(moved.projectId).toBe(lone.projectId);
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: lone.projectId },
          })
        ).customerId,
      ).toBe(right.id);

      const first = await book({
        customerId: wrong.id,
        startTime: hoursFromNow(10),
      });
      await book({
        customerId: wrong.id,
        projectId: first.projectId,
        startTime: hoursFromNow(90),
      });
      const split = (
        await patch(first.id, { customerId: right.id }).expect(200)
      ).body;
      expect(split.projectId).not.toBe(first.projectId);
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: split.projectId },
          })
        ).customerId,
      ).toBe(right.id);
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: first.projectId },
          })
        ).customerId,
      ).toBe(wrong.id);
    });
  });

  describe('the deposit ledger', () => {
    it('records, follows and voids a deposit as the paid flag and the amount change', async () => {
      const customer = await makeCustomer(t);
      const { id } = await book({
        customerId: customer.id,
        startTime: hoursFromNow(48),
        depositAmount: 200,
      });
      const payments = () =>
        t.prisma.payment.findMany({
          where: { appointmentId: id },
          orderBy: { createdAt: 'asc' },
        });
      expect(await payments()).toHaveLength(0);

      await patch(id, { depositPaid: true }).expect(200);
      expect(await payments()).toMatchObject([
        { kind: 'deposit', amount: 200, status: 'verified' },
      ]);

      await patch(id, { depositAmount: 250 }).expect(200);
      expect((await payments())[0].amount).toBe(250);

      const voided = (await patch(id, { depositPaid: false }).expect(200)).body;
      expect((await payments())[0].status).toBe('voided');
      expect(voided.hasDeposit).toBe(false);
    });
  });

  describe('reading', () => {
    it('lists appointments with their project position, newest first, and filters by range', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        startTime: '2026-09-01T10:00:00Z',
        kind: 'consultation',
        status: 'completed',
      });
      await book({
        customerId: customer.id,
        projectId: consultation.projectId,
        startTime: '2026-10-01T10:00:00Z',
      });

      const all = (
        await t.http().get('/v1/appointments').set(bearer(owner)).expect(200)
      ).body;
      expect(all.map((a: { kind: string }) => a.kind)).toEqual([
        'session',
        'consultation',
      ]);
      expect(all[0].projectPosition).toMatchObject({
        sessionNumber: 1,
        hasConsultation: true,
      });

      const october = (
        await t
          .http()
          .get('/v1/appointments')
          .query({ from: '2026-09-15T00:00:00Z' })
          .set(bearer(owner))
          .expect(200)
      ).body;
      expect(october).toHaveLength(1);
    });

    it('answers 404 for an appointment that is not there', async () => {
      const res = await t
        .http()
        .get('/v1/appointments/nope')
        .set(bearer(owner))
        .expect(404);
      expect(res.body.code).toBe('appointment_not_found');
    });
  });
});
