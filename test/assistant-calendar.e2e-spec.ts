import {
  makeAppointment,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { assistantFor, inDays, openAllWeek, ymd } from './helpers/assistant.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Assistant calendar tools (e2e)', () => {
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
      data: { workHours: openAllWeek('09:00', '20:00') },
    });
  });
  afterAll(() => t.close());

  const day = ymd(inDays(4));

  const create = (args: Record<string, unknown> = {}) => {
    const tools = assistantFor(t, owner);
    return makeCustomer(t, { name: 'דנה' }).then((customer) => ({
      tools,
      customer,
      args: {
        customerId: customer.id,
        staffId: owner.staff.id,
        date: day,
        timeSlot: '14:00',
        durationMinutes: 120,
        status: 'confirmed',
        ...args,
      },
    }));
  };

  describe('create_appointment (calendar.server.test.ts)', () => {
    it('inserts the appointment as a manual booking, confirmed with the slot closed, in a project of its own', async () => {
      const { tools, args, customer } = await create({
        tattooDescription: 'ורד',
      });
      expect((await tools.call('create_appointment', args)).status).toBe(
        'pending_approval',
      );
      expect(await t.prisma.appointment.count()).toBe(0);
      await tools.registry.commit('create_appointment', args, tools.actor);
      const created = await t.prisma.appointment.findFirstOrThrow();
      expect(created).toMatchObject({
        customerId: customer.id,
        staffId: owner.staff.id,
        status: 'confirmed',
        slotConfirmed: true,
        durationMinutes: 120,
        tattooDescription: 'ורד',
        source: 'staff_manual',
        isException: false,
      });
      expect(created.projectId).toBeTruthy();
    });

    it('re-validates availability on approval and rejects if the slot is no longer free', async () => {
      const { tools, args, customer } = await create();
      await tools.call('create_appointment', args);
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(new Date(`${day}T14:00:00`).getTime()),
        durationMinutes: 120,
      });
      await expect(
        tools.registry.commit('create_appointment', args, tools.actor),
      ).rejects.toThrow(/slot_taken|אינה זמינה/);
      expect(await t.prisma.appointment.count()).toBe(1);
    });

    it('rejects an outside-working-hours slot without allowException, and books it as a flagged exception with it', async () => {
      const { tools, args } = await create({ timeSlot: '22:00' });
      const refused = await tools.call('create_appointment', args);
      expect(refused).toMatchObject({ status: 'error' });
      expect(refused.message).toContain('outside_working_hours');
      await expect(
        tools.registry.commit('create_appointment', args, tools.actor),
      ).rejects.toThrow(/outside_working_hours/);

      const allowed = { ...args, allowException: true };
      const proposal = await tools.call('create_appointment', allowed);
      expect(proposal.status).toBe('pending_approval');
      expect(tools.proposals[0]?.diff.rows.at(-1)?.label).toBe('שימו לב');
      await tools.registry.commit('create_appointment', allowed, tools.actor);
      expect((await t.prisma.appointment.findFirstOrThrow()).isException).toBe(
        true,
      );
    });

    it('still rejects a genuinely taken slot even with allowException: an exception cannot un-book someone else', async () => {
      const { tools, args, customer } = await create({ allowException: true });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(`${day}T14:00:00`),
        durationMinutes: 120,
      });
      await expect(
        tools.registry.commit('create_appointment', args, tools.actor),
      ).rejects.toThrow(/אינה זמינה/);
    });
  });

  describe('reschedule_appointment', () => {
    const existing = async (tools: ReturnType<typeof assistantFor>) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id);
      return makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(`${ymd(inDays(6))}T11:00:00`),
        durationMinutes: 120,
      }).then((appointment) => ({ appointment, tools }));
    };

    it('moves the appointment and logs a reschedule', async () => {
      const tools = assistantFor(t, owner);
      const { appointment } = await existing(tools);
      const args = {
        appointmentId: appointment.id,
        newDate: day,
        newTimeSlot: '15:00',
      };
      expect((await tools.call('reschedule_appointment', args)).status).toBe(
        'pending_approval',
      );
      expect(tools.proposals[0]?.diff.rows[0]).toMatchObject({
        label: 'מועד התור',
        after: `${day} 15:00`,
      });
      await tools.registry.commit('reschedule_appointment', args, tools.actor);
      const moved = await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      });
      expect(moved.startTime.getTime()).toBe(
        new Date(`${day}T15:00:00`).getTime(),
      );
      expect(moved.isException).toBe(false);
    });

    it('rejects an outside-hours slot without allowException and flags the exception with it', async () => {
      const tools = assistantFor(t, owner);
      const { appointment } = await existing(tools);
      const args = {
        appointmentId: appointment.id,
        newDate: day,
        newTimeSlot: '22:30',
      };
      await expect(
        tools.registry.commit('reschedule_appointment', args, tools.actor),
      ).rejects.toThrow(/outside_working_hours/);
      await tools.registry.commit(
        'reschedule_appointment',
        { ...args, allowException: true },
        tools.actor,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).isException,
      ).toBe(true);
    });
  });

  describe('mark_appointment_status and cancel_appointment', () => {
    it('updates the status, and refuses to complete a tattoo session without close_session', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const session = await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'confirmed',
        staffId: owner.staff.id,
      });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'mark_appointment_status',
        { appointmentId: session.id, status: 'no_show' },
        tools.actor,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: session.id },
          })
        ).status,
      ).toBe('no_show');

      const refused = await tools.call('mark_appointment_status', {
        appointmentId: session.id,
        status: 'completed',
      });
      expect(refused.status).toBe('error');
      expect(refused.message).toContain('close_session');
      await expect(
        tools.registry.commit(
          'mark_appointment_status',
          { appointmentId: session.id, status: 'completed' },
          tools.actor,
        ),
      ).rejects.toThrow(/close_session/);
    });

    it('allows completing a consultation directly', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const consultation = await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        status: 'confirmed',
        staffId: owner.staff.id,
      });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'mark_appointment_status',
        { appointmentId: consultation.id, status: 'completed' },
        tools.actor,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: consultation.id },
          })
        ).status,
      ).toBe('completed');
    });

    it('cancels with the reason recorded in the state log', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        status: 'confirmed',
        staffId: owner.staff.id,
      });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'cancel_appointment',
        { appointmentId: appointment.id, reason: 'חולה' },
        tools.actor,
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('cancelled');
      const log = await t.prisma.stateTransition.findFirst({
        where: { entityId: appointment.id, to: 'cancelled' },
      });
      expect(log?.reason).toBe('חולה');
    });
  });

  describe('close_session', () => {
    const session = async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, { title: 'שרוול' });
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'confirmed',
        staffId: owner.staff.id,
      });
      return { appointment, project };
    };

    it('fails to propose without a price or chargeWaived, and builds a diff otherwise', async () => {
      const { appointment } = await session();
      const tools = assistantFor(t, owner);
      const bad = await tools.call('close_session', {
        appointmentId: appointment.id,
      });
      expect(bad).toMatchObject({ status: 'error' });
      expect(bad.message).toContain('chargeWaived');

      const ok = await tools.call('close_session', {
        appointmentId: appointment.id,
        finalPrice: 1200,
        payments: [{ method: 'cash', amount: 1000 }],
        completesProject: true,
      });
      expect(ok.status).toBe('pending_approval');
      const diff = tools.proposals[0]!.diff;
      expect(diff.summary).toContain('שרוול');
      expect(diff.rows.map((r) => r.label)).toEqual([
        'תור',
        'מחיר סופי',
        'תשלומים שהתקבלו',
        'סיום פרויקט',
      ]);
      expect(diff.rows[1]?.after).toBe('₪1200');
    });

    it('records the price and payments through the finance service as the approving staff member', async () => {
      const { appointment, project } = await session();
      const tools = assistantFor(t, owner);
      const message = await tools.registry.commit(
        'close_session',
        {
          appointmentId: appointment.id,
          finalPrice: 1200,
          chargeWaived: false,
          payments: [{ method: 'cash', amount: 1000 }],
          completesProject: true,
        },
        tools.actor,
      );
      expect(message).toBe('הסשן נסגר בהצלחה. יתרת הפרויקט לתשלום: ₪200.');
      const closed = await t.prisma.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
      });
      expect(closed).toMatchObject({ status: 'completed', finalPrice: 1200 });
      const payment = await t.prisma.payment.findFirstOrThrow({
        where: { projectId: project.id },
      });
      expect(payment).toMatchObject({
        amount: 1000,
        method: 'cash',
        verifiedById: owner.staff.id,
      });
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: project.id },
          })
        ).stage,
      ).toBe('completed');
    });
  });

  describe('read tools', () => {
    it('list_appointments shows the kind, the project, the customer and whether the deposit is in the ledger', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, { title: 'ורד' });
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'confirmed',
        kind: 'session',
        startTime: new Date(`${day}T14:30:00`),
        durationMinutes: 90,
        depositAmount: 200,
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'bit',
          amount: 200,
          status: 'verified',
        },
      });
      const { data } = await assistantFor(t, owner).call('list_appointments', {
        fromDate: day,
        toDate: day,
      });
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        date: day,
        timeSlot: '14:30',
        durationMinutes: 90,
        kindLabel: 'סשן קעקוע',
        statusLabel: 'מאושר',
        customerName: 'דנה',
        projectTitle: 'ורד',
        depositPaid: true,
        depositAmount: 200,
      });
      expect(
        (
          await assistantFor(t, owner).call('list_appointments', {
            fromDate: day,
            toDate: day,
            staffId: 'someone-else',
          })
        ).data,
      ).toEqual([]);
    });

    it('find_free_slots lists the working hours and the booked slots by day', async () => {
      const customer = await makeCustomer(t);
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(`${day}T10:00:00`),
      });
      const { data } = await assistantFor(t, owner).call('find_free_slots', {
        staffId: owner.staff.id,
        fromDate: day,
        days: 2,
      });
      expect(data.weeklyWorkingHours).toHaveLength(7);
      expect(data.weeklyWorkingHours[0]).toMatchObject({
        day: 'ראשון',
        window: '09:00–20:00',
      });
      expect(data.bookedSlotsByDay[day]).toEqual(['10:00']);
    });
  });
});
