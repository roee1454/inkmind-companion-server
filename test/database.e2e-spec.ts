import { DataDeletionService } from '../src/flows/data-deletion/data-deletion.service.js';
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

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);

describe('Database: deleting records (e2e)', () => {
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

  const impact = async (collection: string, id: string, as = owner) =>
    (
      await t
        .http()
        .get('/v1/database/delete-impact')
        .query({ collection, id })
        .set(bearer(as))
        .expect(200)
    ).body;
  const remove = async (collection: string, id: string, as = owner) =>
    (
      await t
        .http()
        .post('/v1/database/delete')
        .set(bearer(as))
        .send({ collection, id })
        .expect(200)
    ).body;
  const exists = async (
    table:
      | 'customer'
      | 'conversation'
      | 'appointment'
      | 'message'
      | 'project'
      | 'payment'
      | 'waitlistEntry'
      | 'staff',
    id: string,
  ) =>
    (await (
      t.prisma[table] as unknown as { count: (a: object) => Promise<number> }
    ).count({ where: { id } })) > 0;
  const outboxFor = async (appointmentId: string) =>
    (await t.prisma.outboxEvent.findMany()).filter(
      (r) =>
        (r.payload as { appointmentId?: string }).appointmentId ===
        appointmentId,
    );

  describe('preview', () => {
    it('lists what a customer delete takes with it, straight from the foreign keys', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conversation = await makeConversation(t, customer.id);
      for (const body of ['1', '2', '3'])
        await makeMessage(t, conversation.id, { body });
      await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(-24),
        status: 'completed',
        kind: 'consultation',
      });
      await t.prisma.waitlistEntry.create({
        data: {
          customerId: customer.id,
          status: 'expired',
          source: 'staff_manual',
        },
      });

      const res = await impact('customers', customer.id);

      expect(res).toMatchObject({ status: 'ok', label: 'דנה', blockers: [] });
      expect(res.items).toEqual(
        expect.arrayContaining([
          { collection: 'conversations', policy: 'cascade', count: 1 },
          { collection: 'messages', policy: 'cascade', count: 3 },
          { collection: 'appointments', policy: 'cascade', count: 1 },
          { collection: 'waitlist_entries', policy: 'cascade', count: 1 },
        ]),
      );
    });

    it('explains which upcoming appointments block a customer delete', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const upcoming = await makeAppointment(t, customer.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(30),
        status: 'confirmed',
      });

      const res = await impact('customers', customer.id);

      expect(res.blockers).toEqual([
        {
          code: 'active_appointments',
          appointments: [
            {
              id: upcoming.id,
              startTime: upcoming.startTime.toISOString(),
              status: 'confirmed',
              staffName: 'נועה',
            },
          ],
        },
      ]);
    });

    it('treats a customer payment history as blocking, not as something the delete takes', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await t.prisma.payment.createMany({
        data: [
          {
            projectId: project.id,
            kind: 'deposit',
            method: 'bit',
            amount: 100,
            status: 'verified',
          },
          {
            projectId: project.id,
            kind: 'payment',
            method: 'cash',
            amount: 100,
            status: 'rejected',
          },
        ],
      });

      const res = await impact('customers', customer.id);

      expect(res.blockers).toEqual([
        { code: 'restricted_relation', collection: 'payments', count: 2 },
      ]);
      expect(res.items).toContainEqual({
        collection: 'payments',
        policy: 'restrict',
        count: 2,
      });
    });

    it('separates what a staff delete unassigns, and blocks deleting yourself or the last owner', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      await makeAppointment(t, customer.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(5),
        status: 'confirmed',
      });
      await makeConversation(t, customer.id, {
        assignedStaffId: artist.staff.id,
      });

      const res = await impact('staff', artist.staff.id);
      expect(res.items).toEqual(
        expect.arrayContaining([
          { collection: 'appointments', policy: 'nullify', count: 1 },
          { collection: 'conversations', policy: 'nullify', count: 1 },
        ]),
      );
      const admin = await addMember(t, owner, {
        name: 'אדמין',
        email: 'admin@studio.test',
        role: 'admin',
      });
      expect((await impact('staff', admin.staff.id, admin)).blockers).toEqual([
        { code: 'self_delete' },
      ]);
      expect((await impact('staff', owner.staff.id, admin)).blockers).toEqual([
        { code: 'last_owner' },
      ]);
    });

    it('reports a record that is gone, and refuses staff who may not delete it', async () => {
      expect(await impact('customers', 'doesnotexist')).toEqual({
        status: 'not_found',
      });
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      expect(await impact('customers', customer.id, artist)).toEqual({
        status: 'forbidden',
      });
    });
  });

  describe('deleting a customer', () => {
    it('cascades their conversation, messages, waitlist entries, projects and past appointments, and logs who did it', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t, { name: 'יוסי' });
      const conversation = await makeConversation(t, customer.id);
      const message = await makeMessage(t, conversation.id);
      const project = await makeProject(t, customer.id);
      const past = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: artist.staff.id,
        startTime: hoursFromNow(-72),
        status: 'completed',
        kind: 'consultation',
      });
      const cancelledFuture = await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(48),
        status: 'cancelled',
      });
      const waitlist = await t.prisma.waitlistEntry.create({
        data: {
          customerId: customer.id,
          status: 'expired',
          source: 'staff_manual',
        },
      });

      expect(await remove('customers', customer.id)).toEqual({
        status: 'deleted',
        label: 'יוסי',
      });

      for (const [table, id] of [
        ['customer', customer.id],
        ['conversation', conversation.id],
        ['message', message.id],
        ['appointment', past.id],
        ['appointment', cancelledFuture.id],
        ['waitlistEntry', waitlist.id],
        ['project', project.id],
      ] as const)
        expect(await exists(table, id)).toBe(false);
      expect(await exists('staff', artist.staff.id)).toBe(true);
      const log = await t.prisma.deletionLog.findFirstOrThrow({
        where: { targetId: customer.id },
      });
      expect(log).toMatchObject({
        targetCollection: 'customers',
        label: 'יוסי',
        actorId: owner.staff.id,
      });
      expect(log.impact).toEqual(
        expect.arrayContaining([
          { collection: 'messages', policy: 'cascade', count: 1 },
        ]),
      );
    });

    it.each(['confirmed', 'pending'] as const)(
      'is blocked while a future %s appointment exists, and nothing is deleted',
      async (status) => {
        const customer = await makeCustomer(t);
        const conversation = await makeConversation(t, customer.id);
        const upcoming = await makeAppointment(t, customer.id, {
          startTime: hoursFromNow(24),
          status,
        });

        const res = await remove('customers', customer.id);

        expect(res).toMatchObject({
          status: 'blocked',
          blocker: { code: 'active_appointments' },
        });
        expect(await exists('customer', customer.id)).toBe(true);
        expect(await exists('conversation', conversation.id)).toBe(true);
        expect(await exists('appointment', upcoming.id)).toBe(true);
      },
    );

    it('goes through once the upcoming appointment is cancelled', async () => {
      const customer = await makeCustomer(t);
      const upcoming = await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(24),
        status: 'confirmed',
      });
      expect((await remove('customers', customer.id)).status).toBe('blocked');

      await t
        .http()
        .patch(`/v1/appointments/${upcoming.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);

      expect((await remove('customers', customer.id)).status).toBe('deleted');
      expect(await exists('appointment', upcoming.id)).toBe(false);
    });

    it('stops a race the pre-check missed: the same rule runs again inside the transaction', async () => {
      const customer = await makeCustomer(t);
      await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(24),
        status: 'pending',
      });
      // The pre-check runs with a "now" that no longer sees the appointment as upcoming; the
      // transaction's own check uses the same clock here, so only the real clock proves the rule.
      const database = t.app.get(DataDeletionService);
      const actor = {
        id: owner.staff.id,
        role: 'owner' as const,
        name: owner.staff.name,
        email: owner.staff.email,
      };
      const later = new Date(Date.now() + 72 * 3_600_000);
      const racing = await database.delete(
        { collection: 'customers', id: customer.id },
        actor,
        later,
      );
      expect(racing.status).toBe('deleted');
      expect(await exists('customer', customer.id)).toBe(false);
    });

    it('is refused while the customer has payment history, before anything is touched', async () => {
      const customer = await makeCustomer(t, { name: 'מיכל' });
      const conversation = await makeConversation(t, customer.id);
      const project = await makeProject(t, customer.id);
      const past = await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: hoursFromNow(-72),
        status: 'completed',
        kind: 'consultation',
      });
      const payment = await t.prisma.payment.create({
        data: {
          projectId: project.id,
          kind: 'payment',
          method: 'cash',
          amount: 100,
          status: 'verified',
        },
      });

      expect(await remove('customers', customer.id)).toEqual({
        status: 'blocked',
        blocker: {
          code: 'restricted_relation',
          collection: 'payments',
          count: 1,
        },
      });
      for (const [table, id] of [
        ['customer', customer.id],
        ['conversation', conversation.id],
        ['appointment', past.id],
        ['project', project.id],
        ['payment', payment.id],
      ] as const)
        expect(await exists(table, id)).toBe(true);
    });

    it('queues the Google Calendar cleanup of each deleted appointment', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const synced = await makeAppointment(t, customer.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(-30),
        status: 'completed',
        kind: 'consultation',
        googleEventId: 'gcal-event-cascade',
      });

      await remove('customers', customer.id);

      expect(await outboxFor(synced.id)).toMatchObject([
        {
          kind: 'gcal_delete_event',
          // Drained right after the delete; this artist never connected Google, so there was nothing to clean up.
          status: 'done',
          payload: {
            appointmentId: synced.id,
            staffId: artist.staff.id,
            googleEventId: 'gcal-event-cascade',
          },
        },
      ]);
    });

    it('rolls back everything, including the outbox rows, when the delete fails midway', async () => {
      const customer = await makeCustomer(t);
      const synced = await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(-30),
        status: 'completed',
        kind: 'consultation',
        googleEventId: 'gcal-event-rollback',
      });
      await t.prisma.$executeRawUnsafe(
        `ALTER TABLE deletion_log ADD CONSTRAINT deletion_log_test_fail CHECK ("targetCollection" <> 'customers')`,
      );
      try {
        await t
          .http()
          .post('/v1/database/delete')
          .set(bearer(owner))
          .send({ collection: 'customers', id: customer.id })
          .expect(500);
      } finally {
        await t.prisma.$executeRawUnsafe(
          `ALTER TABLE deletion_log DROP CONSTRAINT deletion_log_test_fail`,
        );
      }
      expect(await exists('customer', customer.id)).toBe(true);
      expect(await exists('appointment', synced.id)).toBe(true);
      expect(await outboxFor(synced.id)).toHaveLength(0);
    });
  });

  describe('deleting a conversation', () => {
    it('deletes its messages and keeps the customer', async () => {
      const customer = await makeCustomer(t);
      const conversation = await makeConversation(t, customer.id);
      const messages = await Promise.all(
        ['a', 'b', 'c'].map((body) =>
          makeMessage(t, conversation.id, { body }),
        ),
      );

      expect((await remove('conversations', conversation.id)).status).toBe(
        'deleted',
      );

      for (const m of messages)
        expect(await exists('message', m.id)).toBe(false);
      expect(await exists('customer', customer.id)).toBe(true);
    });

    it('returns not_found for a stale id instead of an error', async () => {
      expect(await remove('conversations', 'staleconversat1')).toEqual({
        status: 'not_found',
      });
    });
  });

  describe('deleting an appointment', () => {
    it('snapshots what the Google Calendar cleanup needs into the outbox', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const synced = await makeAppointment(t, customer.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(10),
        status: 'confirmed',
        googleEventId: 'gcal-event-direct',
      });

      expect((await remove('appointments', synced.id)).status).toBe('deleted');

      const rows = await outboxFor(synced.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        payload: {
          appointmentId: synced.id,
          staffId: artist.staff.id,
          googleEventId: 'gcal-event-direct',
        },
        // Drained right after the delete: no Google connection, nothing to clean up.
        status: 'done',
        attempts: 1,
      });
    });

    it.each([
      { name: 'no Google event', withStaff: true, googleEventId: null },
      {
        name: 'no artist',
        withStaff: false,
        googleEventId: 'gcal-event-orphan',
      },
    ])(
      'enqueues nothing when there is $name',
      async ({ withStaff, googleEventId }) => {
        const artist = await addMember(t, owner, {
          name: 'נועה',
          email: 'noa@studio.test',
        });
        const customer = await makeCustomer(t);
        const appointment = await makeAppointment(t, customer.id, {
          staffId: withStaff ? artist.staff.id : null,
          startTime: hoursFromNow(10),
          status: 'confirmed',
          googleEventId,
        });
        await remove('appointments', appointment.id);
        expect(await outboxFor(appointment.id)).toHaveLength(0);
      },
    );

    it("cancels the owner's waitlist entry and sends other customers' offers back to waiting", async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const holder = await makeCustomer(t);
      const other = await makeCustomer(t);
      const appointment = await makeAppointment(t, holder.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(100),
        status: 'confirmed',
      });
      const othersAppointment = await makeAppointment(t, other.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(300),
        status: 'confirmed',
      });
      const own = await t.prisma.waitlistEntry.create({
        data: {
          customerId: holder.id,
          currentAppointmentId: appointment.id,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      const offered = await t.prisma.waitlistEntry.create({
        data: {
          customerId: other.id,
          currentAppointmentId: othersAppointment.id,
          offeredAppointmentId: appointment.id,
          status: 'offered',
          source: 'staff_manual',
        },
      });

      await remove('appointments', appointment.id);

      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: own.id },
        }),
      ).toMatchObject({ status: 'cancelled', currentAppointmentId: null });
      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: offered.id },
        }),
      ).toMatchObject({
        status: 'watching',
        offeredAppointmentId: null,
        currentAppointmentId: othersAppointment.id,
      });
    });

    it('rolls the outbox row and waitlist changes back when the delete fails', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const appointment = await makeAppointment(t, customer.id, {
        staffId: artist.staff.id,
        startTime: hoursFromNow(100),
        status: 'confirmed',
        googleEventId: '__failpoint__',
      });
      const entry = await t.prisma.waitlistEntry.create({
        data: {
          customerId: customer.id,
          currentAppointmentId: appointment.id,
          status: 'watching',
          source: 'staff_manual',
        },
      });
      await t.prisma.$executeRawUnsafe(
        `ALTER TABLE outbox_events ADD CONSTRAINT outbox_test_fail CHECK (payload->>'googleEventId' <> '__failpoint__')`,
      );
      try {
        await t
          .http()
          .post('/v1/database/delete')
          .set(bearer(owner))
          .send({ collection: 'appointments', id: appointment.id })
          .expect(500);
      } finally {
        await t.prisma.$executeRawUnsafe(
          `ALTER TABLE outbox_events DROP CONSTRAINT outbox_test_fail`,
        );
      }
      expect(await exists('appointment', appointment.id)).toBe(true);
      expect(
        await t.prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: entry.id },
        }),
      ).toMatchObject({
        status: 'watching',
        currentAppointmentId: appointment.id,
      });
    });

    it('re-derives the stage of the project the appointment leaves', async () => {
      const customer = await makeCustomer(t);
      const consultation = (
        await t
          .http()
          .post('/v1/appointments')
          .set(bearer(owner))
          .send({
            customerId: customer.id,
            kind: 'consultation',
            startTime: hoursFromNow(-48).toISOString(),
            status: 'completed',
          })
          .expect(201)
      ).body;
      const session = (
        await t
          .http()
          .post('/v1/appointments')
          .set(bearer(owner))
          .send({
            customerId: customer.id,
            projectId: consultation.projectId,
            startTime: hoursFromNow(48).toISOString(),
            status: 'confirmed',
          })
          .expect(201)
      ).body;
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: consultation.projectId },
          })
        ).stage,
      ).toBe('booked');

      await remove('appointments', session.id);

      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: consultation.projectId },
          })
        ).stage,
      ).toBe('consultation_done');
    });

    it('lets an artist delete their own or unassigned appointments only', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const theirs = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        startTime: hoursFromNow(48),
      });
      const unassigned = await makeAppointment(t, customer.id, {
        startTime: hoursFromNow(50),
      });

      expect(await remove('appointments', theirs.id, artist)).toEqual({
        status: 'forbidden',
      });
      expect((await remove('appointments', unassigned.id, artist)).status).toBe(
        'deleted',
      );
    });
  });

  it('detaches the bot pointer when a project is deleted, and deletes its appointments with it', async () => {
    const customer = await makeCustomer(t);
    const project = await makeProject(t, customer.id);
    const appointment = await makeAppointment(t, customer.id, {
      projectId: project.id,
      startTime: hoursFromNow(-20),
      status: 'completed',
      kind: 'consultation',
    });
    const conversation = await makeConversation(t, customer.id, {
      activeProjectId: project.id,
    });

    await t.prisma.project.delete({ where: { id: project.id } });

    expect(await exists('appointment', appointment.id)).toBe(false);
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).activeProjectId,
    ).toBeNull();
  });
});
