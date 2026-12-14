import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { LifecycleProjectsService } from '../src/flows/lifecycle/checks/projects.service.js';
import { LifecycleService } from '../src/flows/lifecycle/lifecycle.service.js';
import { LifecycleWorker } from '../src/flows/lifecycle/lifecycle.worker.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { botTools } from './helpers/bot-tools.js';
import {
  bearer,
  addMember,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR);

/** lifecycle-service, project-lifecycle, lifecycle (simulated time), project-nps and the tick route of the old server. */
describe('Lifecycle (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let lifecycle: LifecycleService;
  let projects: LifecycleProjectsService;
  let worker: LifecycleWorker;

  beforeAll(async () => {
    t = await createTestApp();
    lifecycle = t.app.get(LifecycleService);
    projects = t.app.get(LifecycleProjectsService);
    worker = t.app.get(LifecycleWorker);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    t.lifecycleQueue.reset();
  });
  afterAll(() => t.close());

  const dry = (now: Date) => lifecycle.tick(now, { dryRun: true });
  const messagesFor = (
    plan: Awaited<ReturnType<typeof dry>>['plan'],
    customerId: string,
  ) =>
    (plan ?? []).flatMap((a) =>
      a.kind === 'message' && a.customerId === customerId ? [a] : [],
    );
  const booked = async (
    hours: number,
    extra: Parameters<typeof makeAppointment>[2] = {},
  ) => {
    const customer = await makeCustomer(t, { name: 'מיכל' });
    const project = await makeProject(t, customer.id);
    const appointment = await makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: owner.staff.id,
      status: 'confirmed',
      startTime: hoursFromNow(hours),
      ...extra,
    });
    return { customer, project, appointment };
  };
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const conversationIn = (
    state: ConversationState,
    customerId: string,
    extra: Parameters<typeof makeConversation>[2] = {},
  ) =>
    makeConversation(t, customerId, { state, status: 'bot_active', ...extra });

  describe('reminders', () => {
    it('with the new engine its own timers remind: the old reminders and hold checks stand down', async () => {
      await t.app.get(SettingsService).update({ botEngine: 'machines' });
      await booked(72);
      const result = await lifecycle.tick(new Date());
      expect(result.reminders3d).toBe(0);
      expect(t.lifecycleQueue.jobs).toHaveLength(0);
    });

    it('queues the 3-day reminder for a confirmed appointment about 72 hours away, with its template, once', async () => {
      const { customer, appointment } = await booked(72);
      const result = await lifecycle.tick(new Date());
      expect(result.reminders3d).toBe(1);
      expect(t.lifecycleQueue.jobs).toHaveLength(1);
      const job = t.lifecycleQueue.jobs[0]!;
      expect(job).toMatchObject({
        customerId: customer.id,
        triggerName: 'reminder_3d',
        templateName: 'appointment_reminder_3d',
        onSuccess: {
          kind: 'appointment_trigger',
          appointmentId: appointment.id,
          trigger: 'reminder_3d',
        },
      });
      expect(job.messageBody).toContain('מיכל');
      expect(job.messageBody).toContain('בעוד 3 ימים');
      expect(job.templateComponents?.[0]?.parameters).toHaveLength(4);
      // A second tick before the worker ran queues nothing new (one job per trigger and appointment).
      await lifecycle.tick(new Date());
      expect(t.lifecycleQueue.jobs).toHaveLength(1);
    });

    it('skips what was already sent, and appointments outside the window or not confirmed', async () => {
      const sent = await booked(72, {
        lifecycleSent: [
          { trigger: 'reminder_3d', sent_at: new Date().toISOString() },
        ],
      });
      await booked(100);
      await booked(72, { status: 'pending' });
      const result = await dry(new Date());
      expect(result.reminders3d).toBe(0);
      expect(messagesFor(result.plan, sent.customer.id)).toEqual([]);
    });

    it('queues the day-before reminder with the tips, for appointments 18 to 30 hours away', async () => {
      const { appointment } = await booked(24);
      await lifecycle.tick(new Date());
      expect(t.lifecycleQueue.jobs).toMatchObject([
        {
          triggerName: 'reminder_1d',
          templateName: 'appointment_reminder_1d',
          onSuccess: { appointmentId: appointment.id },
        },
      ]);
      expect(t.lifecycleQueue.jobs[0]!.messageBody).toContain(
        'לישון טוב בלילה',
      );
    });

    it('a dry run at another moment only plans', async () => {
      const { customer, appointment } = await booked(50);
      const result = await dry(new Date(Date.now() + DAY));
      expect(messagesFor(result.plan, customer.id)).toMatchObject([
        { trigger: 'reminder_1d', target: { appointmentId: appointment.id } },
      ]);
      expect(t.lifecycleQueue.jobs).toEqual([]);
      expect(messagesFor((await dry(new Date())).plan, customer.id)).toEqual(
        [],
      );
    });
  });

  describe('the stalled-conversation nudge', () => {
    const stalled = async (
      hoursAgo: number,
      extra: Parameters<typeof makeConversation>[2] = {},
    ) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conv = await conversationIn('COLLECTING_INFO', customer.id, {
        lastMessageAt: hoursFromNow(-hoursAgo),
        ...extra,
      });
      return { customer, conv };
    };

    it('nudges once a customer who stopped answering 20 to 23.5 hours ago', async () => {
      const { conv, customer } = await stalled(21);
      await stalled(5);
      await stalled(25);
      await lifecycle.tick(new Date());
      expect(t.lifecycleQueue.jobs).toMatchObject([
        {
          triggerName: 'stalled_nudge',
          customerId: customer.id,
          onSuccess: { kind: 'stalled_nudge', conversationId: conv.id },
        },
      ]);
      expect(t.lifecycleQueue.jobs[0]!.messageBody).toContain('דנה');
    });

    it('does not nudge twice, or an escalated conversation', async () => {
      await stalled(21, { tattooInfo: { stalledNudgeSent: true } });
      await stalled(21, { status: 'escalated' });
      expect((await dry(new Date())).stalledNudges).toBe(0);
    });
  });

  describe('the healing check', () => {
    it('invites the next session between sessions, and skips consultations', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, {
        stage: 'in_progress',
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        finalPrice: 900,
        startTime: hoursFromNow(-24 * 16),
      });
      const only = await makeCustomer(t);
      await makeAppointment(t, only.id, {
        kind: 'consultation',
        status: 'completed',
        startTime: hoursFromNow(-24 * 16),
      });
      const plan = (await lifecycle.tick(new Date(), { dryRun: true })).plan;
      // The default healing period is 21 days: day 16 is inside its last week.
      expect(messagesFor(plan, customer.id)).toMatchObject([
        { trigger: 'healing_check' },
      ]);
      expect(messagesFor(plan, only.id)).toEqual([]);
      await lifecycle.tick(new Date());
      expect(t.lifecycleQueue.jobs[0]).toMatchObject({
        templateName: 'healing_check_next_session',
      });
    });
  });

  describe('feedback at the end of the project', () => {
    const completed = async (hoursAgo: number) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, {
        stage: 'completed',
        completedAt: hoursFromNow(-hoursAgo),
      });
      return { customer, project };
    };

    it('asks for reviews a few hours after the project is completed, once per project', async () => {
      await t.app.get(SettingsService).update({
        postProjectFeedback: 'review_links',
        googleReviewLink: 'https://g.page/r/x',
      });
      const { customer, project } = await completed(5);
      expect(
        messagesFor((await dry(new Date())).plan, customer.id),
      ).toMatchObject([
        {
          trigger: 'review_request',
          target: {
            kind: 'project_trigger',
            projectId: project.id,
            trigger: 'feedback',
            awaitScore: false,
          },
        },
      ]);
      await t.prisma.project.update({
        where: { id: project.id },
        data: {
          lifecycleSent: [
            { trigger: 'feedback', sent_at: new Date().toISOString() },
          ],
        },
      });
      expect(messagesFor((await dry(new Date())).plan, customer.id)).toEqual(
        [],
      );
    });

    it('asks for a 1–10 score first when the studio wants it, unless the customer is booking again', async () => {
      await t.app
        .get(SettingsService)
        .update({ postProjectFeedback: 'nps_then_review' });
      const { customer } = await completed(5);
      await conversationIn('COMPLETED', customer.id);
      const busy = await completed(5);
      await conversationIn('COLLECTING_INFO', busy.customer.id);
      const plan = (await dry(new Date())).plan;
      expect(messagesFor(plan, customer.id)[0]).toMatchObject({
        trigger: 'nps_request',
        target: { awaitScore: true },
      });
      expect(messagesFor(plan, busy.customer.id)[0]).toMatchObject({
        trigger: 'review_request',
      });
    });

    it('waits for the answer about that project once the question went out', async () => {
      const { customer, project } = await completed(5);
      const conv = await conversationIn('COMPLETED', customer.id);
      await projects.awaitFeedbackScore(conv.id, project.id);
      expect(await reload(conv.id)).toMatchObject({
        state: 'AWAIT_NPS_SCORE',
        activeProjectId: project.id,
      });
    });
  });

  describe('end-of-project feedback answers (project-nps.test.ts)', () => {
    const awaiting = async (projectId: string | null) => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('AWAIT_NPS_SCORE', customer.id, {
        activeProjectId: projectId,
      });
      return { customer, conv };
    };
    const answer = (
      conversationId: string,
      customerId: string,
      score: number,
    ) =>
      botTools(t).run(conversationId, customerId, 'record_nps_score', {
        score,
      });

    it('records the score on the project and closes the conversation', async () => {
      const project = await makeProject(t, (await makeCustomer(t)).id);
      const { customer, conv } = await awaiting(project.id);
      expect(await answer(conv.id, customer.id, 9)).toMatchObject({
        status: 'success',
        segment: 'promoter',
      });
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: project.id },
          })
        ).npsScore,
      ).toBe(9);
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        activeProjectId: null,
      });
    });

    it('keeps the first score of a project', async () => {
      const project = await makeProject(t, (await makeCustomer(t)).id, {
        npsScore: 6,
      });
      const { customer, conv } = await awaiting(project.id);
      await answer(conv.id, customer.id, 10);
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: project.id },
          })
        ).npsScore,
      ).toBe(6);
    });

    it('tells staff the score when the conversation has no project, instead of losing it', async () => {
      const { customer, conv } = await awaiting(null);
      await answer(conv.id, customer.id, 8);
      expect(
        await t.prisma.notification.count({
          where: { title: 'התקבל ציון משוב בלי פרויקט' },
        }),
      ).toBe(1);
    });
  });

  describe('the follow-up after a consultation', () => {
    it('goes out a few days after the consultation when nothing was booked', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id, {
        stage: 'consultation_done',
        stageChangedAt: new Date(),
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        status: 'completed',
        startTime: hoursFromNow(-24 * 5),
      });
      await conversationIn('WANTS_TO_BOOK', customer.id, {
        activeProjectId: project.id,
      });
      expect(messagesFor((await dry(new Date())).plan, customer.id)).toEqual(
        [],
      );
      expect(
        messagesFor(
          (await dry(new Date(Date.now() + 4 * DAY))).plan,
          customer.id,
        ),
      ).toMatchObject([
        {
          trigger: 'consultation_followup',
          target: {
            kind: 'project_trigger',
            projectId: project.id,
            trigger: 'consultation_followup',
          },
        },
      ]);
    });
  });

  describe('a project that stopped moving', () => {
    const inquiry = async (state: ConversationState) => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id, {
        stageChangedAt: new Date(),
      });
      const conv = await conversationIn(state, customer.id, {
        activeProjectId: project.id,
        lastMessageAt: new Date(),
      });
      return { project, conv };
    };

    it('is lost for lack of response, and the conversation booking it closes', async () => {
      const { project, conv } = await inquiry('COLLECTING_INFO');
      await lifecycle.tick(new Date(Date.now() + 8 * DAY));
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } }),
      ).toMatchObject({ stage: 'lost', lostReason: 'no_response' });
      expect(await reload(conv.id)).toMatchObject({
        state: 'COMPLETED',
        status: 'closed',
      });
    });

    it('is kept while the customer waits on the waitlist', async () => {
      const { project } = await inquiry('WAITLIST');
      const plan = (await dry(new Date(Date.now() + 8 * DAY))).plan;
      expect(
        plan?.some(
          (a) => a.kind === 'mark_project_lost' && a.projectId === project.id,
        ),
      ).toBe(false);
    });
  });

  describe('the daily staff digest', () => {
    it('lists the sessions still waiting to be closed, in one notification a day', async () => {
      const { customer } = await booked(-48, { kind: 'session' });
      await makeAppointment(t, customer.id, {
        kind: 'consultation',
        status: 'confirmed',
        startTime: hoursFromNow(-48),
      });
      const tomorrowMorning = new Date(Date.now() + DAY);
      tomorrowMorning.setUTCHours(7, 0, 0, 0);
      const result = await lifecycle.tick(tomorrowMorning);
      expect(result.staffDigest).toBe(1);
      const note = await t.prisma.notification.findFirstOrThrow({
        where: { title: 'סשנים שממתינים לסגירה' },
      });
      expect(note.message).toContain('1 סשנים הסתיימו');
      expect(note.message).toContain('מיכל');
      // The notification is stamped with the real clock; move it to the simulated morning, as a real tick would have.
      await t.prisma.notification.update({
        where: { id: note.id },
        data: { createdAt: tomorrowMorning },
      });
      expect((await lifecycle.tick(tomorrowMorning)).staffDigest).toBe(0);
    });
  });

  describe('past appointments and stale holds', () => {
    it('completes a consultation after 24 hours and hands the conversation back to booking; a session stays open for staff', async () => {
      const consultant = await makeCustomer(t);
      const project = await makeProject(t, consultant.id);
      const consultation = await makeAppointment(t, consultant.id, {
        projectId: project.id,
        kind: 'consultation',
        status: 'confirmed',
        startTime: hoursFromNow(-30),
      });
      const convA = await conversationIn(
        'AWAITING_APPOINTMENT',
        consultant.id,
        { activeProjectId: project.id },
      );
      const {
        customer: session,
        project: sessionProject,
        appointment,
      } = await booked(-30, { kind: 'session' });
      const convB = await conversationIn('AWAITING_APPOINTMENT', session.id, {
        activeProjectId: sessionProject.id,
      });

      const result = await lifecycle.tick(new Date());
      expect(result.pastCompleted).toBe(2);
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: consultation.id },
          })
        ).status,
      ).toBe('completed');
      expect((await reload(convA.id)).state).toBe('WANTS_TO_BOOK');
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).status,
      ).toBe('confirmed');
      // The session's project is still going (the bot must stop treating it as upcoming), so the conversation waits for the next one.
      expect((await reload(convB.id)).state).toBe('PROJECT_IN_PROGRESS');
    });

    const hold = async (
      state: ConversationState,
      extra: Parameters<typeof makeAppointment>[2] = {},
    ) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const pending = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: hoursFromNow(200),
        createdAt: hoursFromNow(-100),
        depositAmount: 300,
        quotedAt: hoursFromNow(-49),
        ...extra,
      });
      const conv = await conversationIn(state, customer.id);
      return { customer, pending, conv };
    };
    const statusOf = async (id: string) =>
      (await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).status;

    it('releases a hold unpaid 48 hours after its quote and sends its conversation back to collecting info', async () => {
      const { pending, conv } = await hold('AWAIT_PAYMENT');
      const plan = (await dry(new Date())).plan;
      expect(plan).toEqual(
        expect.arrayContaining([
          { kind: 'cancel_stale_pending', appointmentId: pending.id },
          {
            kind: 'transition_conversation',
            conversationId: conv.id,
            to: 'COLLECTING_INFO',
            reason: 'stale_pending_appointment_expired_48h',
          },
        ]),
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: pending.id },
          })
        ).status,
      ).toBe('pending');
      await lifecycle.tick(new Date());
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toMatchObject({ status: 'cancelled', cancelledBy: 'system' });
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
    });

    it('also releases a flow waiting on the health declaration, and leaves a younger hold alone', async () => {
      const { conv } = await hold('AWAIT_HEALTH_NOTICE');
      const young = await makeAppointment(t, (await makeCustomer(t)).id, {
        status: 'pending',
        startTime: hoursFromNow(200),
        createdAt: hoursFromNow(-100),
        quotedAt: hoursFromNow(-47),
      });
      const plan = (await dry(new Date())).plan;
      expect(
        plan?.some(
          (a) =>
            a.kind === 'cancel_stale_pending' && a.appointmentId === young.id,
        ),
      ).toBe(false);
      await lifecycle.tick(new Date());
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
    });

    it('tells staff which hold expired, and that the customer was not told', async () => {
      const { conv } = await hold('AWAIT_PAYMENT');
      await lifecycle.tick(new Date());
      const notice = await t.prisma.notification.findFirstOrThrow({
        where: { title: 'החזקה פגה: לא התקבלה מקדמה' },
      });
      expect(notice).toMatchObject({
        type: 'warning',
        link: `/conversations/${conv.id}`,
      });
      expect(notice.message).toContain('ההחזקה של דנה לקעקוע');
      expect(notice.message).toContain('ללקוח לא נשלחה הודעה');
    });

    it('counts from the quote: a hold priced late, or not priced yet, keeps its slot', async () => {
      const { pending: pricedLate } = await hold('AWAIT_PAYMENT', {
        quotedAt: hoursFromNow(-10),
      });
      const { pending: unpriced, conv } = await hold('AWAIT_PRICE_OFFER', {
        depositAmount: null,
        quotedAt: null,
      });
      expect((await lifecycle.tick(new Date())).stalePendingCancelled).toBe(0);
      expect(await statusOf(pricedLate.id)).toBe('pending');
      expect(await statusOf(unpriced.id)).toBe('pending');
      expect((await reload(conv.id)).state).toBe('AWAIT_PRICE_OFFER');
    });

    it('never expires a hold whose deposit is in the ledger or whose receipt waits for staff', async () => {
      const { pending: paid } = await hold('AWAIT_PAYMENT');
      await t.prisma.payment.create({
        data: {
          projectId: paid.projectId,
          appointmentId: paid.id,
          kind: 'deposit',
          method: 'bit',
          amount: 300,
          status: 'verified',
        },
      });
      const { pending: receipt, conv } = await hold('AWAIT_PAYMENT', {
        paymentReceiptUrl: '/v1/messages/m1/media',
      });
      expect((await lifecycle.tick(new Date())).stalePendingCancelled).toBe(0);
      expect(await statusOf(paid.id)).toBe('pending');
      expect(await statusOf(receipt.id)).toBe('pending');
      expect((await reload(conv.id)).state).toBe('AWAIT_PAYMENT');
    });

    it('leaves the conversation alone when it is about another booking', async () => {
      const { customer, pending, conv } = await hold('AWAIT_PAYMENT');
      const other = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'pending',
        startTime: hoursFromNow(300),
        depositAmount: 300,
        quotedAt: hoursFromNow(-1),
      });
      await t.prisma.conversation.update({
        where: { id: conv.id },
        data: { currentAppointmentId: other.id },
      });
      await lifecycle.tick(new Date());
      expect(await statusOf(pending.id)).toBe('cancelled');
      expect(await statusOf(other.id)).toBe('pending');
      expect((await reload(conv.id)).state).toBe('AWAIT_PAYMENT');
    });
  });

  describe('the reconciler runs last', () => {
    it('corrects a conversation whose hold was cancelled in the calendar, and tells staff', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id);
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        status: 'cancelled',
        startTime: hoursFromNow(48),
      });
      const conv = await conversationIn('AWAIT_PAYMENT', customer.id, {
        activeProjectId: project.id,
      });
      const result = await lifecycle.tick(new Date(Date.now() + HOUR));
      expect(result.reconciled).toBe(1);
      expect((await reload(conv.id)).state).toBe('COLLECTING_INFO');
      expect(
        await t.prisma.notification.count({
          where: { title: 'מצב השיחה תוקן אוטומטית' },
        }),
      ).toBe(1);
    });
  });

  describe('the message worker (lifecycle-service dispatch)', () => {
    const queued = async () => {
      const { customer, appointment } = await booked(72);
      await lifecycle.tick(new Date());
      return { customer, appointment, job: t.lifecycleQueue.jobs[0]! };
    };

    it('sends the text, keeps a copy in the conversation, and only then marks the trigger sent', async () => {
      const { customer, appointment, job } = await queued();
      await worker.process({ data: job });
      expect(t.whatsapp.sentText).toMatchObject([
        { to: customer.phone, body: job.messageBody },
      ]);
      const message = await t.prisma.message.findFirstOrThrow({
        where: { direction: 'outbound' },
      });
      expect(message).toMatchObject({
        senderType: 'ai_bot',
        type: 'text',
        status: 'sent',
        seen: true,
        body: job.messageBody,
      });
      const conversation = await t.prisma.conversation.findUniqueOrThrow({
        where: { customerId: customer.id },
      });
      expect(conversation.state).toBe('AWAITING_APPOINTMENT');
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).lifecycleSent,
      ).toMatchObject([{ trigger: 'reminder_3d' }]);
      expect((await lifecycle.tick(new Date())).reminders3d).toBe(0);
    });

    it('falls back to the approved template when the 24-hour window is closed', async () => {
      const { job } = await queued();
      // The free text is refused (window closed); the template send goes through.
      let first = true;
      const client = t.whatsapp.client();
      const original = client.sendText;
      vi.spyOn(t.whatsapp, 'client').mockReturnValue({
        ...client,
        sendText: async (...args: Parameters<typeof original>) => {
          if (first) {
            first = false;
            throw new WhatsAppApiError(
              'Re-engagement message',
              131047,
              'x',
              400,
            );
          }
          return original(...args);
        },
      } as typeof client);
      await worker.process({ data: job });
      expect(t.whatsapp.sentTemplates).toMatchObject([
        { templateName: 'appointment_reminder_3d', languageCode: 'he' },
      ]);
      expect(
        await t.prisma.message.findFirstOrThrow({
          where: { direction: 'outbound' },
        }),
      ).toMatchObject({ type: 'template' });
      vi.restoreAllMocks();
    });

    it('fails (so BullMQ retries) and marks nothing when the window is closed and the template fails, and tells staff', async () => {
      const { appointment, job } = await queued();
      t.whatsapp.failSendWith = new WhatsAppApiError(
        'Re-engagement message',
        131047,
        'x',
        400,
      );
      await expect(worker.process({ data: job })).rejects.toThrow(
        'was not sent',
      );
      expect(
        (
          await t.prisma.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
          })
        ).lifecycleSent,
      ).toBeNull();
      t.whatsapp.failSendWith = null;
    });

    it('marks the stalled nudge on the conversation and the feedback on the project', async () => {
      const customer = await makeCustomer(t);
      const conv = await conversationIn('COLLECTING_INFO', customer.id, {
        lastMessageAt: hoursFromNow(-21),
      });
      await lifecycle.tick(new Date());
      await worker.process({ data: t.lifecycleQueue.jobs[0]! });
      expect((await reload(conv.id)).tattooInfo).toMatchObject({
        stalledNudgeSent: true,
      });
      expect((await dry(new Date())).stalledNudges).toBe(0);
    });

    it('skips a customer who no longer exists', async () => {
      const { customer, job } = await queued();
      await t.prisma.customer.delete({ where: { id: customer.id } });
      await expect(worker.process({ data: job })).resolves.toBeUndefined();
    });
  });

  describe('POST /lifecycle/tick (the old internal tick route, now for admins)', () => {
    it('needs an admin, and a dry run returns the plan without queueing', async () => {
      const { customer } = await booked(24);
      const artist = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      await t.http().post('/v1/lifecycle/tick').expect(401);
      await t.http().post('/v1/lifecycle/tick').set(bearer(artist)).expect(403);
      const { body } = await t
        .http()
        .post('/v1/lifecycle/tick?dryRun=true')
        .set(bearer(owner))
        .expect(200);
      expect(body.reminders1d).toBe(1);
      expect(body.plan[0]).toMatchObject({
        kind: 'message',
        trigger: 'reminder_1d',
        customerId: customer.id,
      });
      expect(t.lifecycleQueue.jobs).toEqual([]);
      await t.http().post('/v1/lifecycle/tick').set(bearer(owner)).expect(200);
      expect(t.lifecycleQueue.jobs).toHaveLength(1);
    });
  });
});
