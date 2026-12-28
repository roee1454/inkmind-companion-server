import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import { LifecycleService } from '../src/flows/lifecycle/lifecycle.service.js';
import { LifecycleWorker } from '../src/flows/lifecycle/lifecycle.worker.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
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

/**
 * What the lifecycle still does beside the booking engine: the follow-up after a consultation, losing a
 * project that stopped moving, and the staff digest. Reminders, nudges, holds and reviews are the engine's
 * timers (docs/bot-spec), so they are tested in the acceptance suites.
 */
describe('Lifecycle (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let lifecycle: LifecycleService;
  let worker: LifecycleWorker;

  beforeAll(async () => {
    t = await createTestApp();
    lifecycle = t.app.get(LifecycleService);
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
  const afterConsultation = async () => {
    const customer = await makeCustomer(t, { name: 'מיכל' });
    const project = await makeProject(t, customer.id, {
      stage: 'consultation_done',
      stageChangedAt: hoursFromNow(-24 * 4),
    });
    await makeAppointment(t, customer.id, {
      projectId: project.id,
      kind: 'consultation',
      status: 'completed',
      startTime: hoursFromNow(-24 * 5),
    });
    await makeConversation(t, customer.id, {
      status: 'bot_active',
      activeProjectId: project.id,
    });
    return { customer, project };
  };

  describe('the follow-up after a consultation', () => {
    it('goes out a few days after the consultation when nothing was booked', async () => {
      const { customer, project } = await afterConsultation();
      expect(
        messagesFor((await dry(hoursFromNow(-24 * 2))).plan, customer.id),
      ).toEqual([]);
      expect(messagesFor((await dry(new Date())).plan, customer.id)).toMatchObject([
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

    it('stays quiet while the customer is booking with the bot', async () => {
      const { customer } = await afterConsultation();
      await t.prisma.bookingRequest.create({
        data: { customerId: customer.id, state: 'choosing_slot' },
      });
      expect(messagesFor((await dry(new Date())).plan, customer.id)).toEqual([]);
    });
  });

  describe('a project that stopped moving', () => {
    const inquiry = async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id, {
        stageChangedAt: new Date(),
      });
      const conv = await makeConversation(t, customer.id, {
        status: 'bot_active',
        activeProjectId: project.id,
        lastMessageAt: new Date(),
      });
      return { customer, project, conv };
    };

    it('is lost for lack of response; the conversation is left alone', async () => {
      const { project, conv } = await inquiry();
      await lifecycle.tick(new Date(Date.now() + 8 * DAY));
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } }),
      ).toMatchObject({ stage: 'lost', lostReason: 'no_response' });
      expect(
        await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } }),
      ).toMatchObject({ status: 'bot_active' });
    });

    it('is kept while the customer waits on the waitlist or books with the bot', async () => {
      const waiting = await inquiry();
      await t.prisma.waitlistEntry.create({
        data: { customerId: waiting.customer.id, status: 'watching', source: 'ai_bot' },
      });
      const booking = await inquiry();
      await t.prisma.bookingRequest.create({
        data: { customerId: booking.customer.id, state: 'collecting_details' },
      });
      const plan = (await dry(new Date(Date.now() + 8 * DAY))).plan;
      const lost = (plan ?? []).flatMap((a) =>
        a.kind === 'mark_project_lost' ? [a.projectId] : [],
      );
      expect(lost).not.toContain(waiting.project.id);
      expect(lost).not.toContain(booking.project.id);
    });
  });

  describe('the daily staff digest', () => {
    it('lists the sessions still waiting to be closed, in one notification a day', async () => {
      const customer = await makeCustomer(t, { name: 'מיכל' });
      await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        kind: 'session',
        status: 'confirmed',
        startTime: hoursFromNow(-48),
      });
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

  describe('the message worker', () => {
    const queued = async () => {
      const { customer, project } = await afterConsultation();
      await lifecycle.tick(new Date());
      return { customer, project, job: t.lifecycleQueue.jobs[0]! };
    };

    it('sends the text, keeps a copy in the conversation, and only then marks the trigger sent', async () => {
      const { customer, project, job } = await queued();
      await worker.process({ data: job });
      expect(t.whatsapp.sentText).toMatchObject([
        { to: customer.phone, body: job.messageBody },
      ]);
      expect(
        await t.prisma.message.findFirstOrThrow({
          where: { direction: 'outbound' },
        }),
      ).toMatchObject({
        senderType: 'ai_bot',
        type: 'text',
        status: 'sent',
        body: job.messageBody,
      });
      expect(
        (await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } }))
          .lifecycleSent,
      ).toMatchObject([{ trigger: 'consultation_followup' }]);
      expect((await lifecycle.tick(new Date())).consultationFollowups).toBe(0);
    });

    const closeWindowOnce = () => {
      let first = true;
      const client = t.whatsapp.client();
      const original = client.sendText;
      vi.spyOn(t.whatsapp, 'client').mockReturnValue({
        ...client,
        sendText: async (...args: Parameters<typeof original>) => {
          if (first) {
            first = false;
            throw new WhatsAppApiError('Re-engagement message', 131047, 'x', 400);
          }
          return original(...args);
        },
      } as typeof client);
    };

    it('falls back to the approved template when the 24-hour window is closed', async () => {
      const { job } = await queued();
      closeWindowOnce();
      await worker.process({ data: job });
      expect(t.whatsapp.sentTemplates).toMatchObject([
        { templateName: 'consultation_followup', languageCode: 'he' },
      ]);
      vi.restoreAllMocks();
    });

    it('writes in the language of the conversation, the template too (BC-201)', async () => {
      const { customer } = await afterConsultation();
      await t.prisma.conversation.update({ where: { customerId: customer.id }, data: { language: 'en' } });
      await lifecycle.tick(new Date());
      const job = t.lifecycleQueue.jobs[0]!;
      expect(job.messageBody).toContain('How was the consultation');
      closeWindowOnce();
      await worker.process({ data: job });
      expect(t.whatsapp.sentTemplates).toMatchObject([
        { templateName: 'consultation_followup', languageCode: 'en' },
      ]);
      vi.restoreAllMocks();
    });

    it('fails (so BullMQ retries) and marks nothing when the template fails too', async () => {
      const { project, job } = await queued();
      t.whatsapp.failSendWith = new WhatsAppApiError('Re-engagement message', 131047, 'x', 400);
      await expect(worker.process({ data: job })).rejects.toThrow('was not sent');
      expect(
        (await t.prisma.project.findUniqueOrThrow({ where: { id: project.id } }))
          .lifecycleSent,
      ).toBeNull();
      t.whatsapp.failSendWith = null;
    });

    it('skips a customer who no longer exists', async () => {
      const { customer, job } = await queued();
      await t.prisma.customer.delete({ where: { id: customer.id } });
      await expect(worker.process({ data: job })).resolves.toBeUndefined();
    });
  });

  describe('POST /lifecycle/tick (for admins)', () => {
    it('needs an admin, and a dry run returns the plan without queueing', async () => {
      const { customer } = await afterConsultation();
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
      expect(body.consultationFollowups).toBe(1);
      expect(body.plan[0]).toMatchObject({
        kind: 'message',
        trigger: 'consultation_followup',
        customerId: customer.id,
      });
      expect(t.lifecycleQueue.jobs).toEqual([]);
      await t.http().post('/v1/lifecycle/tick').set(bearer(owner)).expect(200);
      expect(t.lifecycleQueue.jobs).toHaveLength(1);
    });
  });
});
