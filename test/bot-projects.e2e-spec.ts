import { AppointmentHoldsService } from '../src/domain/appointments/availability/holds.service.js';
import {
  INQUIRY_TITLE,
  InquiryProjectService,
} from '../src/domain/projects/inquiry/inquiry-project.service.js';
import { ProjectPromptContextLoader } from '../src/flows/bot/turn/project-prompt-context.loader.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import { botTools } from './helpers/bot-tools.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const HOUR = 3_600_000;
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR);

/** booking-scope.test.ts, project-prompt-context.test.ts and project-booking.test.ts: the bot books inside projects. */
describe('Bot bookings inside projects (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let inquiry: InquiryProjectService;
  let holds: AppointmentHoldsService;
  const bot = () => botTools(t);

  beforeAll(async () => {
    t = await createTestApp();
    inquiry = t.app.get(InquiryProjectService);
    holds = t.app.get(AppointmentHoldsService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek() },
    });
    await t.app.get(SettingsService).update({ aiEnabled: true });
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
  const finishedSession = async (customerId: string, projectId?: string) => {
    const project = projectId
      ? { id: projectId }
      : await makeProject(t, customerId);
    return makeAppointment(t, customerId, {
      projectId: project.id,
      staffId: owner.staff.id,
      kind: 'session',
      status: 'completed',
      startTime: hoursFromNow(-24 * 5),
      finalPrice: 1000,
    });
  };
  const completeProject = (id: string) =>
    t.prisma.project.update({
      where: { id },
      data: { completedAt: new Date(), stage: 'completed' },
    });
  const holdVia = (conversationId: string, customerId: string, days: number) =>
    bot().run(conversationId, customerId, 'collect_tattoo_info', {
      staffId: owner.staff.id,
      date: ymd(inDays(days)),
      timeSlot: '11:00',
      durationHours: 3,
      designDescription: 'המשך',
      placementSpot: 'יד',
    });

  describe('two people booking together', () => {
    it('creates a separate pending hold and project for the friend, and keeps the first', async () => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('COLLECTING_INFO', customer.id);
      const result = await bot().run(
        conv.id,
        customer.id,
        'collect_tattoo_info',
        {
          type: 'sketch',
          staffId: owner.staff.id,
          date: ymd(inDays(10)),
          timeSlot: '10:00',
          additionalSessions: [
            {
              personName: 'נועה',
              type: 'sketch',
              staffId: owner.staff.id,
              date: ymd(inDays(10)),
              timeSlot: '11:00',
            },
          ],
        },
      );
      expect(result.status).toBe('success');
      expect(result.message).toContain('נועה');
      const holds = await t.prisma.appointment.findMany({
        where: { customerId: customer.id, status: 'pending' },
        orderBy: { startTime: 'asc' },
      });
      expect(holds).toHaveLength(2);
      expect(holds[1]?.tattooDescription).toContain('נועה');
      expect(holds[0]?.projectId).not.toBe(holds[1]?.projectId);
    });

    it('says which person could not be booked instead of dropping them', async () => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('COLLECTING_INFO', customer.id);
      const result = await bot().run(
        conv.id,
        customer.id,
        'collect_tattoo_info',
        {
          type: 'sketch',
          staffId: owner.staff.id,
          date: ymd(inDays(10)),
          timeSlot: '10:00',
          additionalSessions: [
            {
              personName: 'נועה',
              type: 'tattoo',
              designDescription: 'שרוול מלא',
              staffId: owner.staff.id,
              date: ymd(inDays(10)),
              timeSlot: '12:00',
            },
          ],
        },
      );
      expect(result.message).toContain('נועה: לא נקבע');
      expect(
        await t.prisma.appointment.count({
          where: { customerId: customer.id, status: 'pending' },
        }),
      ).toBe(1);
    });
  });

  describe('the next session and a touch-up (booking-scope.test.ts)', () => {
    it('goes straight to collecting details and holds the slot in the same project, without asking for a photo', async () => {
      const customer = await makeCustomer(t);
      const session = await finishedSession(customer.id);
      // The writer derives the stage in production; a row made by hand needs it set.
      await t.prisma.project.update({
        where: { id: session.projectId! },
        data: { stage: 'in_progress' },
      });
      const conv = await conversationIn(
        'PROJECT_IN_PROGRESS',
        customer.id,
        session.projectId,
      );
      expect(
        await bot().run(conv.id, customer.id, 'start_booking'),
      ).toMatchObject({ status: 'success' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'COLLECTING_INFO',
        activeProjectId: session.projectId,
      });
      expect(await holdVia(conv.id, customer.id, 30)).toMatchObject({
        status: 'success',
      });
      const hold = await t.prisma.appointment.findFirstOrThrow({
        where: { customerId: customer.id, status: 'pending' },
      });
      expect(hold).toMatchObject({
        projectId: session.projectId,
        kind: 'session',
      });
    });

    it('is refused when nothing is under way', async () => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('COMPLETED', customer.id);
      expect(
        await bot().run(conv.id, customer.id, 'start_booking', {
          scope: 'next_session',
        }),
      ).toMatchObject({ status: 'error' });
      expect((await reload(conv.id)).state).toBe('COMPLETED');
    });

    const finishedPiece = async () => {
      const customer = await makeCustomer(t);
      const session = await finishedSession(customer.id);
      await completeProject(session.projectId!);
      const conv = await conversationIn('COMPLETED', customer.id);
      return { customer, project: session.projectId!, conv };
    };

    it('a touch-up goes to staff while the studio has no touch-up policy', async () => {
      await t.prisma.settings.updateMany({
        data: { touchUpPolicy: null, touchUpFreeDays: null },
      });
      const { customer, project, conv } = await finishedPiece();
      await bot().run(conv.id, customer.id, 'start_booking', {
        scope: 'touch_up',
      });
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        status: 'escalated',
        staffCallReason: 'touch_up_request',
        activeProjectId: project,
      });
    });

    it("holds a touch-up in the finished piece's project, which stays completed", async () => {
      await t.prisma.settings.updateMany({
        data: { touchUpPolicy: 'free_within_days', touchUpFreeDays: 30 },
      });
      const { customer, project, conv } = await finishedPiece();
      expect(
        await bot().run(conv.id, customer.id, 'start_booking', {
          scope: 'touch_up',
        }),
      ).toMatchObject({ status: 'success' });
      expect(await holdVia(conv.id, customer.id, 20)).toMatchObject({
        status: 'success',
      });
      const hold = await t.prisma.appointment.findFirstOrThrow({
        where: { customerId: customer.id, status: 'pending' },
      });
      expect(hold).toMatchObject({ projectId: project, kind: 'touch_up' });
      expect(
        (await t.prisma.project.findUniqueOrThrow({ where: { id: project } }))
          .stage,
      ).toBe('completed');
      expect((await reload(conv.id)).tattooInfo).toMatchObject({
        bookingScope: 'touch_up',
        touchUpTerms: 'free',
      });
    });

    it('after a consultation books the tattoo, and a second consultation only when the customer asked for one', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        status: 'completed',
        startTime: hoursFromNow(-48),
      });
      const conv = await conversationIn(
        'WANTS_TO_BOOK',
        customer.id,
        project.id,
      );
      expect(
        await bot().run(conv.id, customer.id, 'choose_booking_track', {
          track: 'sketch',
        }),
      ).toMatchObject({ status: 'error' });
      expect((await reload(conv.id)).state).toBe('WANTS_TO_BOOK');
      expect(
        await bot().run(conv.id, customer.id, 'choose_booking_track', {
          track: 'sketch',
          customerAskedForConsultation: true,
        }),
      ).toMatchObject({ status: 'success' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'COLLECTING_INFO',
        activeProjectId: project.id,
      });
    });
  });

  describe('the project facts a bot turn reads (project-prompt-context.test.ts)', () => {
    it('reads the artist estimate, the finished sessions, the next booked one and the verified deposit', async () => {
      const customer = await makeCustomer(t);
      const first = await finishedSession(customer.id);
      const project = first.projectId!;
      await t.prisma.project.update({
        where: { id: project },
        data: { estimatedSessions: 3, quoteMin: 1100, quoteMax: 1400 },
      });
      const next = await makeAppointment(t, customer.id, {
        projectId: project,
        kind: 'session',
        status: 'confirmed',
        startTime: hoursFromNow(24 * 14),
      });
      await t.prisma.payment.createMany({
        data: [
          {
            projectId: project,
            appointmentId: first.id,
            kind: 'payment',
            method: 'bit',
            amount: 1000,
            status: 'verified',
          },
          {
            projectId: project,
            appointmentId: next.id,
            kind: 'deposit',
            method: 'bit',
            amount: 300,
            status: 'verified',
          },
        ],
      });
      const ctx = await t.app
        .get(ProjectPromptContextLoader)
        .load(project, new Date());
      expect(ctx).toMatchObject({
        sessionsDone: 1,
        estimatedSessions: 3,
        quote: { min: 1100, max: 1400 },
        depositCredited: 300,
        nextSessionFrom: null,
      });
      expect(ctx?.nextBooked).not.toBeNull();
    });

    it('gives nothing for a conversation without a project, or a project that is gone', async () => {
      const loader = t.app.get(ProjectPromptContextLoader);
      expect(await loader.load(null, new Date())).toBeNull();
      expect(await loader.load('missingproject1', new Date())).toBeNull();
    });
  });

  describe('booking inside a project (project-booking.test.ts)', () => {
    it('books "continue to tattoo" as the next step of the consultation\'s project', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        status: 'completed',
        startTime: hoursFromNow(-24),
      });
      const res = await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          projectId: project.id,
          customerId: customer.id,
          staffId: owner.staff.id,
          startTime: inDays(30).toISOString(),
          kind: 'session',
          allowException: true,
        })
        .expect(201);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: res.body.id },
        }),
      ).toMatchObject({ projectId: project.id, kind: 'session' });
    });

    it('explains in Hebrew when the chosen project belongs to someone else', async () => {
      const mine = await makeCustomer(t);
      const other = await makeCustomer(t);
      const project = await makeProject(t, mine.id);
      const res = await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send({
          projectId: project.id,
          customerId: other.id,
          staffId: owner.staff.id,
          startTime: inDays(31).toISOString(),
          allowException: true,
        })
        .expect(400);
      expect(JSON.stringify(res.body)).toContain(
        'הפרויקט שנבחר שייך ללקוח אחר',
      );
    });

    it("keeps the bot's holds in the project it is booking for, across a rebooked hold", async () => {
      const customer = await makeCustomer(t);
      const conv = await makeConversation(t, customer.id);
      const hold = (days: number) =>
        holds.createPendingHold({
          customerId: customer.id,
          staffId: owner.staff.id,
          date: ymd(inDays(days)),
          timeSlot: '10:00',
          durationHours: 2,
          kind: 'session',
          tattooDescription: 'ורד',
        });
      const first = await hold(40);
      const firstHold = await t.prisma.appointment.findUniqueOrThrow({
        where: { id: first.appointmentId! },
      });
      expect((await reload(conv.id)).activeProjectId).toBe(firstHold.projectId);
      const second = await hold(41);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: second.appointmentId! },
          })
        ).projectId,
      ).toBe(firstHold.projectId);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: firstHold.id },
          })
        ).status,
      ).toBe('cancelled');
    });

    it('starts a fresh project for the next inquiry once the funnel completes', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        status: 'completed',
        chargeWaived: true,
        startTime: hoursFromNow(-30),
      });
      const conv = await conversationIn(
        'AWAITING_APPOINTMENT',
        customer.id,
        project.id,
      );
      const { ConversationStateService } =
        await import('../src/domain/conversations/state/state.service.js');
      await t.app
        .get(ConversationStateService)
        .transition(conv.id, 'COMPLETED', { actor: 'system', reason: 'test' });
      expect((await reload(conv.id)).activeProjectId).toBeNull();
    });

    it('opens an inquiry project when a customer asks to book, and the first hold joins and names it', async () => {
      const customer = await makeCustomer(t);
      const conv = await makeConversation(t, customer.id);
      const projectId = await inquiry.ensure(conv.id, customer.id, 'new');
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      ).toMatchObject({
        stage: 'inquiry',
        title: INQUIRY_TITLE,
        customerId: customer.id,
      });
      expect((await reload(conv.id)).activeProjectId).toBe(projectId);
      const hold = await holds.createPendingHold({
        customerId: customer.id,
        staffId: owner.staff.id,
        date: ymd(inDays(42)),
        timeSlot: '10:00',
        durationHours: 0.5,
        kind: 'consultation',
        tattooDescription: 'פגישת סקיצה: נמר על היד',
      });
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: hold.appointmentId! },
          })
        ).projectId,
      ).toBe(projectId);
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      ).toMatchObject({
        stage: 'consultation_scheduled',
        title: 'פגישת סקיצה: נמר על היד',
      });
    });

    it('reuses an empty inquiry, continues a project in progress, and starts a new one for a new booking', async () => {
      const customer = await makeCustomer(t);
      const conv = await makeConversation(t, customer.id);
      const empty = await inquiry.ensure(conv.id, customer.id, 'new');
      expect(await inquiry.ensure(conv.id, customer.id, 'new')).toBe(empty);
      await makeAppointment(t, customer.id, {
        projectId: empty,
        kind: 'consultation',
        status: 'completed',
        startTime: hoursFromNow(-24),
      });
      expect(await inquiry.ensure(conv.id, customer.id, 'continue')).toBe(
        empty,
      );
      const second = await inquiry.ensure(conv.id, customer.id, 'new');
      expect(second).not.toBe(empty);
      expect((await reload(conv.id)).activeProjectId).toBe(second);
    });

    it('does not continue a project that was lost or completed', async () => {
      const customer = await makeCustomer(t);
      const conv = await makeConversation(t, customer.id);
      const old = await inquiry.ensure(conv.id, customer.id, 'new');
      await t.prisma.project.update({
        where: { id: old },
        data: { lostAt: new Date(), lostReason: 'no_response', stage: 'lost' },
      });
      expect(await inquiry.ensure(conv.id, customer.id, 'continue')).not.toBe(
        old,
      );
    });
  });
});
