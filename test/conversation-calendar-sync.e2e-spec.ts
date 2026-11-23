import { ConversationAdvanceService } from '../src/modules/conversation-state/conversation-advance.service.js';
import { ConversationReconciler } from '../src/modules/conversation-state/conversation-reconciler.service.js';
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
import type { ConversationState } from '../src/generated/prisma/enums.js';

const HOUR = 3_600_000;
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR);
const anHourAhead = () => new Date(Date.now() + HOUR);

/** after-appointment.test.ts, reconciler.test.ts and the no-show cases of project-booking.test.ts. */
describe('The conversation follows the calendar (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let advance: ConversationAdvanceService;
  let reconciler: ConversationReconciler;

  beforeAll(async () => {
    t = await createTestApp();
    advance = t.app.get(ConversationAdvanceService);
    reconciler = t.app.get(ConversationReconciler);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  const conversationIn = (
    state: ConversationState,
    customerId: string,
    activeProjectId: string | null = null,
  ) =>
    makeConversation(t, customerId, {
      state,
      activeProjectId,
      status: 'bot_active',
    });
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const completeProject = (id: string) =>
    t.prisma.project.update({
      where: { id },
      data: { completedAt: new Date(), stage: 'completed' },
    });
  const lastTransition = (conversationId: string) =>
    t.prisma.stateTransition.findFirstOrThrow({
      where: { entity: 'conversations', entityId: conversationId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

  describe('what happens once an appointment is over (ConversationAdvanceService)', () => {
    const finished = async (
      customerId: string,
      kind: 'session' | 'consultation',
      projectId?: string,
    ) => {
      const project = projectId
        ? { id: projectId }
        : await makeProject(t, customerId);
      return makeAppointment(t, customerId, {
        projectId: project.id,
        kind,
        status: 'completed',
        startTime: hoursFromNow(-30),
        ...(kind === 'session' ? { finalPrice: 1000 } : {}),
      });
    };
    const run = async (appointment: Awaited<ReturnType<typeof finished>>) => {
      const plan = await advance.plan(appointment, {
        upcomingAfter: new Date(),
        reason: 'test_advance',
      });
      if (plan) await advance.apply(plan, 'system');
      return plan;
    };

    it('after a session of a project that goes on, waits for the next session and keeps the project', async () => {
      const customer = await makeCustomer(t);
      const session = await finished(customer.id, 'session');
      const conv = await conversationIn(
        'AWAITING_APPOINTMENT',
        customer.id,
        session.projectId,
      );
      expect(await run(session)).toMatchObject({ to: 'PROJECT_IN_PROGRESS' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'PROJECT_IN_PROGRESS',
        activeProjectId: session.projectId,
      });
    });

    it('ends the funnel when the session completed the project, and lets go of it', async () => {
      const customer = await makeCustomer(t);
      const session = await finished(customer.id, 'session');
      await completeProject(session.projectId!);
      const conv = await conversationIn(
        'AWAITING_APPOINTMENT',
        customer.id,
        session.projectId,
      );
      expect(await run(session)).toMatchObject({ to: 'COMPLETED' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        activeProjectId: null,
      });
    });

    it('ends the funnel of a conversation between sessions once closing a session completes the project', async () => {
      const customer = await makeCustomer(t);
      const session = await finished(customer.id, 'session');
      const conv = await conversationIn(
        'PROJECT_IN_PROGRESS',
        customer.id,
        session.projectId,
      );
      expect(await run(session)).toBeNull();
      await completeProject(session.projectId!);
      expect(await run(session)).toMatchObject({ to: 'COMPLETED' });
      expect((await reload(conv.id)).state).toBe('COMPLETED');
    });

    it('leaves a conversation between sessions of another project alone', async () => {
      const customer = await makeCustomer(t);
      const other = await finished(customer.id, 'session');
      const session = await finished(customer.id, 'session');
      await completeProject(session.projectId!);
      await conversationIn('PROJECT_IN_PROGRESS', customer.id, other.projectId);
      expect(await run(session)).toBeNull();
    });

    it('after a consultation goes on to booking the tattoo in the same project, with the bot back in charge', async () => {
      const customer = await makeCustomer(t);
      const consultation = await finished(customer.id, 'consultation');
      const conv = await t.prisma.conversation.create({
        data: {
          customerId: customer.id,
          state: 'AWAITING_APPOINTMENT',
          activeProjectId: consultation.projectId,
          status: 'staff_handling',
          isStaffCalled: true,
          staffCallReason: 'consultation_alert',
        },
      });
      expect(await run(consultation)).toMatchObject({ to: 'WANTS_TO_BOOK' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'WANTS_TO_BOOK',
        activeProjectId: consultation.projectId,
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      });
    });
  });

  describe('the reconciler (reconciler.test.ts)', () => {
    const open = async (
      customerId: string,
      status: 'pending' | 'confirmed' | 'cancelled',
      hours = 48,
    ) => {
      const project = await makeProject(t, customerId);
      return makeAppointment(t, customerId, {
        projectId: project.id,
        kind: 'session',
        status,
        startTime: hoursFromNow(hours),
      });
    };

    it('sends a conversation back to collecting info when staff cancelled its hold, and tells staff', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const hold = await open(customer.id, 'cancelled');
      const conv = await conversationIn(
        'AWAIT_PAYMENT',
        customer.id,
        hold.projectId,
      );
      const plan = await reconciler.plan(anHourAhead());
      expect(plan).toMatchObject([
        {
          conversationId: conv.id,
          from: 'AWAIT_PAYMENT',
          to: 'COLLECTING_INFO',
          reason: 'reconciler_hold_gone',
        },
      ]);
      // Planning changes nothing.
      expect((await reload(conv.id)).state).toBe('AWAIT_PAYMENT');
      await reconciler.apply(plan[0]!);
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
      expect(await lastTransition(conv.id)).toMatchObject({
        from: 'AWAIT_PAYMENT',
        to: 'COLLECTING_INFO',
        actor: 'system',
        reason: 'reconciler_hold_gone',
      });
      expect(
        await t.prisma.notification.findFirstOrThrow({
          where: { title: 'מצב השיחה תוקן אוטומטית' },
        }),
      ).toMatchObject({ link: `/conversations/${conv.id}` });
    });

    it('moves a conversation on to the booked appointment when staff confirmed the hold by hand', async () => {
      const customer = await makeCustomer(t);
      const booked = await open(customer.id, 'confirmed');
      const conv = await conversationIn(
        'AWAIT_PRICE_OFFER',
        customer.id,
        booked.projectId,
      );
      for (const action of await reconciler.plan(anHourAhead()))
        await reconciler.apply(action);
      expect((await reload(conv.id)).state).toBe('AWAITING_APPOINTMENT');
    });

    it('ends the wait between sessions once the project was completed', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        startTime: hoursFromNow(-48),
        finalPrice: 800,
      });
      const conv = await conversationIn(
        'PROJECT_IN_PROGRESS',
        customer.id,
        project.id,
      );
      await completeProject(project.id);
      for (const action of await reconciler.plan(anHourAhead()))
        await reconciler.apply(action);
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        activeProjectId: null,
      });
    });

    it('leaves a conversation whose state matches the facts alone', async () => {
      const customer = await makeCustomer(t);
      const hold = await open(customer.id, 'pending');
      await conversationIn('AWAIT_PAYMENT', customer.id, hold.projectId);
      expect(await reconciler.plan(anHourAhead())).toEqual([]);
    });

    it('lets a state younger than the grace period be: the flow that set it may still be finishing', async () => {
      const customer = await makeCustomer(t);
      const hold = await open(customer.id, 'cancelled');
      const conv = await conversationIn(
        'AWAIT_PAYMENT',
        customer.id,
        hold.projectId,
      );
      await t.prisma.stateTransition.create({
        data: {
          entity: 'conversations',
          entityId: conv.id,
          from: 'COLLECTING_INFO',
          to: 'AWAIT_PAYMENT',
          actor: 'bot',
          reason: 'x',
        },
      });
      expect(await reconciler.plan(new Date())).toEqual([]);
      expect(await reconciler.plan(anHourAhead())).toHaveLength(1);
    });
  });

  describe('right after staff change the calendar', () => {
    it('moves a conversation between sessions to the next session staff booked on the spot, without telling staff', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        startTime: hoursFromNow(-3),
        finalPrice: 800,
      });
      const conv = await conversationIn(
        'PROJECT_IN_PROGRESS',
        customer.id,
        project.id,
      );
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'confirmed',
        startTime: hoursFromNow(24 * 21),
      });
      await reconciler.reconcileCustomer(customer.id);
      expect(await reload(conv.id)).toMatchObject({
        state: 'AWAITING_APPOINTMENT',
        activeProjectId: project.id,
      });
      expect(await lastTransition(conv.id)).toMatchObject({
        from: 'PROJECT_IN_PROGRESS',
        to: 'AWAITING_APPOINTMENT',
        reason: 'reconciler_session_booked',
      });
      expect(
        await t.prisma.notification.count({
          where: { title: 'מצב השיחה תוקן אוטומטית' },
        }),
      ).toBe(0);
    });

    it('the calendar API does it: cancelling a hold sends its conversation back to collecting info at once', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const hold = await makeAppointment(t, customer.id, {
        projectId: project.id,
        staffId: owner.staff.id,
        status: 'pending',
        startTime: inDays(5),
      });
      const conv = await conversationIn(
        'AWAIT_PRICE_OFFER',
        customer.id,
        project.id,
      );
      await t
        .http()
        .patch(`/v1/appointments/${hold.id}`)
        .set(bearer(owner))
        .send({ status: 'cancelled' })
        .expect(200);
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
    });

    it('the calendar API does it: booking an appointment by hand moves a conversation waiting on a hold', async () => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('AWAIT_PRICE_OFFER', customer.id);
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
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          customerId: customer.id,
          staffId: owner.staff.id,
          startTime: inDays(6).toISOString(),
          status: 'confirmed',
          allowException: true,
        })
        .expect(201);
      expect((await reload(conv.id)).state).toBe('AWAITING_APPOINTMENT');
    });
  });

  describe('a no-show (project-booking.test.ts)', () => {
    const noShow = (id: string) =>
      t
        .http()
        .patch(`/v1/appointments/${id}`)
        .set(bearer(owner))
        .send({ status: 'no_show' })
        .expect(200);

    it('does not close a conversation that is booking something else', async () => {
      const customer = await makeCustomer(t);
      const old = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(-5),
      });
      const conv = await conversationIn('COLLECTING_INFO', customer.id);
      await noShow(old.id);
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
    });

    it('still closes the conversation that was waiting for exactly that appointment', async () => {
      const customer = await makeCustomer(t);
      const awaited = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(-5),
      });
      const conv = await conversationIn('AWAITING_APPOINTMENT', customer.id);
      await noShow(awaited.id);
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        status: 'closed',
        staffCallReason: 'no_show',
      });
      expect(await lastTransition(conv.id)).toMatchObject({
        actor: 'staff',
        reason: 'appointment_no_show',
      });
    });

    it('a finished consultation hands the conversation back to the bot to book the tattoo', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const consultation = await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(-2),
      });
      const conv = await conversationIn(
        'AWAITING_APPOINTMENT',
        customer.id,
        project.id,
      );
      await t
        .http()
        .patch(`/v1/appointments/${consultation.id}`)
        .set(bearer(owner))
        .send({ status: 'completed' })
        .expect(200);
      expect(await reload(conv.id)).toMatchObject({
        state: 'WANTS_TO_BOOK',
        activeProjectId: project.id,
      });
      expect(await lastTransition(conv.id)).toMatchObject({
        reason: 'sketch_completed_loop_to_tattoo',
      });
    });
  });

  describe('closing a session', () => {
    it('moves the conversation between sessions, or ends the funnel when it completes the project', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const session = await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: hoursFromNow(-3),
      });
      const conv = await conversationIn(
        'AWAITING_APPOINTMENT',
        customer.id,
        project.id,
      );
      await t
        .http()
        .post(`/v1/appointments/${session.id}/close-session`)
        .set(bearer(owner))
        .send({
          finalPrice: 900,
          chargeWaived: false,
          payments: [{ method: 'cash', amount: 900 }],
          completesProject: true,
        })
        .expect(200);
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        activeProjectId: null,
      });
    });
  });
});
