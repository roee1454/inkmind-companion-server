import { ProjectsService } from '../src/domain/projects/projects.service.js';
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

const hoursFromNow = (h: number) =>
  new Date(Date.now() + h * 3_600_000).toISOString();

describe('Projects (e2e)', () => {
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

  const book = async (body: Record<string, unknown>) =>
    (
      await t
        .http()
        .post('/v1/appointments')
        .set(bearer(owner))
        .send(body)
        .expect(201)
    ).body;
  const patchAppointment = (id: string, body: Record<string, unknown>) =>
    t.http().patch(`/v1/appointments/${id}`).set(bearer(owner)).send(body);
  const stageOf = async (id: string) =>
    (await t.prisma.project.findUniqueOrThrow({ where: { id } })).stage;
  const projectLog = (id: string) =>
    t.prisma.stateTransition.findMany({
      where: { entity: 'projects', entityId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  const post = (url: string, body: object = {}, as = owner) =>
    t.http().post(url).set(bearer(as)).send(body);

  describe('stage', () => {
    it('walks the funnel from consultation to a finished multi-session piece', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(48),
      });
      const projectId = consultation.projectId;
      expect(await stageOf(projectId)).toBe('consultation_scheduled');

      await patchAppointment(consultation.id, { status: 'completed' }).expect(
        200,
      );
      expect(await stageOf(projectId)).toBe('consultation_done');

      await t.app
        .get(ProjectsService)
        .recordQuote(projectId, { min: 1500, max: 2000 });
      expect(await stageOf(projectId)).toBe('quoted');

      const session = await book({
        customerId: customer.id,
        projectId,
        startTime: hoursFromNow(48),
      });
      await patchAppointment(session.id, { status: 'confirmed' }).expect(200);
      expect(await stageOf(projectId)).toBe('booked');

      await post(`/v1/appointments/${session.id}/close-session`, {
        finalPrice: 1800,
        chargeWaived: false,
        payments: [],
        completesProject: false,
      }).expect(200);
      expect(await stageOf(projectId)).toBe('in_progress');

      await post(`/v1/projects/${projectId}/complete`).expect(200);
      expect(await stageOf(projectId)).toBe('completed');

      expect(
        (await projectLog(projectId)).map((x) => [
          x.from,
          x.to,
          x.actor,
          x.reason,
        ]),
      ).toEqual([
        ['inquiry', 'consultation_scheduled', 'staff', 'staff_created'],
        ['consultation_scheduled', 'consultation_done', 'staff', 'staff_edit'],
        ['consultation_done', 'quoted', 'staff', 'price_quote_sent'],
        ['quoted', 'booked', 'staff', 'staff_edit'],
        ['booked', 'in_progress', 'staff', 'session_closed'],
        ['in_progress', 'completed', 'staff', 'completed_manually'],
      ]);
    });

    it('moves back when the booked session is cancelled', async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(48),
        status: 'confirmed',
      });
      await t.prisma.project.update({
        where: { id: session.projectId },
        data: { quoteSentAt: new Date() },
      });
      await patchAppointment(session.id, { status: 'pending' }).expect(200);
      await patchAppointment(session.id, { status: 'confirmed' }).expect(200);
      expect(await stageOf(session.projectId)).toBe('booked');

      await patchAppointment(session.id, { status: 'cancelled' }).expect(200);
      expect(await stageOf(session.projectId)).toBe('quoted');
    });

    it('re-derives both projects when an appointment moves between them', async () => {
      const customer = await makeCustomer(t);
      const first = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(48),
        status: 'confirmed',
      });
      const second = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(60),
      });

      await t
        .http()
        .put(`/v1/projects/${second.projectId}/appointments/${first.id}`)
        .set(bearer(owner))
        .expect(200);

      expect(await stageOf(first.projectId)).toBe('inquiry');
      expect(await stageOf(second.projectId)).toBe('consultation_scheduled');
    });
  });

  describe('milestones', () => {
    it('marks a project lost with its reason, logs who did it, and reopens it', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-48),
        status: 'completed',
      });

      const lost = (
        await post(`/v1/projects/${consultation.projectId}/lost`, {
          reason: 'price',
          note: 'יקר לו',
        }).expect(200)
      ).body;
      expect(lost).toMatchObject({
        stage: 'lost',
        lostReason: 'price',
        lostNote: 'יקר לו',
      });
      const log = await projectLog(consultation.projectId);
      expect(log.at(-1)).toMatchObject({
        from: 'consultation_done',
        to: 'lost',
        actor: 'staff',
        reason: 'marked_lost:price',
      });

      const reopened = (
        await post(`/v1/projects/${consultation.projectId}/reopen`).expect(200)
      ).body;
      expect(reopened).toMatchObject({
        stage: 'consultation_done',
        lostReason: null,
      });
      await post(`/v1/projects/${consultation.projectId}/reopen`).expect(409);
    });

    it('refuses to lose a project that still has a booking', async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(72),
        status: 'confirmed',
      });
      const res = await post(`/v1/projects/${session.projectId}/lost`, {
        reason: 'no_response',
      }).expect(409);
      expect(res.body.code).toBe('project_has_active_appointments');
      expect(
        (
          await t.prisma.project.findUniqueOrThrow({
            where: { id: session.projectId },
          })
        ).lostAt,
      ).toBeNull();
    });

    it('completes a project by hand and refuses to complete it twice, or a lost one', async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(-24),
        status: 'no_show',
      });
      await post(`/v1/projects/${session.projectId}/complete`).expect(200);
      await post(`/v1/projects/${session.projectId}/complete`).expect(409);

      const other = await makeProject(t, customer.id, {
        lostAt: new Date(),
        stage: 'lost',
      });
      const res = await post(`/v1/projects/${other.id}/complete`).expect(409);
      expect(res.body.code).toBe('project_is_lost');
    });

    it('lets an artist manage only their own or unassigned projects', async () => {
      const artist = await addMember(t, owner, {
        name: 'נועה',
        email: 'noa@studio.test',
      });
      const customer = await makeCustomer(t);
      const theirs = await makeProject(t, customer.id, {
        primaryStaffId: owner.staff.id,
      });
      await post(
        `/v1/projects/${theirs.id}/lost`,
        { reason: 'price' },
        artist,
      ).expect(403);

      const details = (
        await t
          .http()
          .get(`/v1/projects/${theirs.id}`)
          .set(bearer(artist))
          .expect(200)
      ).body;
      expect(details.canManage).toBe(false);
    });

    it('records a sent quote, which moves the project to quoted, and keeps the estimate unless told', async () => {
      const customer = await makeCustomer(t);
      const hold = await book({
        customerId: customer.id,
        startTime: hoursFromNow(96),
      });
      const projects = t.app.get(ProjectsService);
      const projectId = hold.projectId;

      await projects.recordQuote(projectId, {
        min: 1200,
        max: 1600,
        estimatedSessions: 3,
      });
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      ).toMatchObject({
        stage: 'quoted',
        quoteMin: 1200,
        quoteMax: 1600,
        estimatedSessions: 3,
      });
      expect((await projectLog(projectId)).at(-1)).toMatchObject({
        to: 'quoted',
        reason: 'price_quote_sent',
      });

      await projects.recordQuote(projectId, { min: 1300, max: 1700 });
      expect(
        (await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }))
          .estimatedSessions,
      ).toBe(3);
      await projects.recordQuote(projectId, {
        min: 1300,
        max: 1700,
        estimatedSessions: null,
      });
      expect(
        (await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }))
          .estimatedSessions,
      ).toBeNull();
    });
  });

  describe('panel', () => {
    it("shows the project with its timeline and the customer's other projects", async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const consultation = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-72),
        status: 'completed',
      });
      await book({
        customerId: customer.id,
        projectId: consultation.projectId,
        startTime: hoursFromNow(72),
        status: 'confirmed',
      });
      const other = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(96),
      });

      const details = (
        await t
          .http()
          .get(`/v1/projects/${consultation.projectId}`)
          .set(bearer(owner))
          .expect(200)
      ).body;

      expect(details).toMatchObject({
        stage: 'booked',
        canManage: true,
        customer: { id: customer.id, name: 'דנה' },
      });
      expect(
        details.timeline.map((a: { kind: string; status: string }) => [
          a.kind,
          a.status,
        ]),
      ).toEqual([
        ['consultation', 'completed'],
        ['session', 'confirmed'],
      ]);
      expect(details.timeline[1].projectPosition).toMatchObject({
        sessionNumber: 1,
        hasConsultation: true,
      });
      expect(details.otherProjects.map((p: { id: string }) => p.id)).toEqual([
        other.projectId,
      ]);
    });

    it('saves the name, quote and estimate without moving the stage, and refuses an inverted range', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-24),
        status: 'completed',
      });
      const url = `/v1/projects/${consultation.projectId}`;

      await t
        .http()
        .patch(url)
        .set(bearer(owner))
        .send({
          title: 'שרוול יפני',
          quoteMin: 4500,
          quoteMax: 6000,
          estimatedSessions: 3,
        })
        .expect(200);
      expect(
        await t.prisma.project.findUniqueOrThrow({
          where: { id: consultation.projectId },
        }),
      ).toMatchObject({
        title: 'שרוול יפני',
        quoteMin: 4500,
        quoteMax: 6000,
        estimatedSessions: 3,
        stage: 'consultation_done',
      });
      const res = await t
        .http()
        .patch(url)
        .set(bearer(owner))
        .send({ quoteMin: 9000, quoteMax: 1000 })
        .expect(400);
      expect(res.body.code).toBe('quote_range_invalid');
    });

    it('moves an appointment to another project or splits it out, and re-derives both', async () => {
      const customer = await makeCustomer(t);
      const consultation = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-48),
        status: 'completed',
      });
      const misfiled = await book({
        customerId: customer.id,
        projectId: consultation.projectId,
        startTime: hoursFromNow(48),
        status: 'confirmed',
      });
      const target = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-24),
        status: 'completed',
      });

      await t
        .http()
        .put(`/v1/projects/${target.projectId}/appointments/${misfiled.id}`)
        .set(bearer(owner))
        .expect(200);
      expect(await stageOf(consultation.projectId)).toBe('consultation_done');
      expect(await stageOf(target.projectId)).toBe('booked');

      const { projectId } = (
        await post(`/v1/projects/from-appointment/${misfiled.id}`).expect(201)
      ).body;
      expect(projectId).not.toBe(target.projectId);
      expect(
        await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
      ).toMatchObject({ customerId: customer.id, stage: 'booked' });
    });

    it("offers the customer's appointments from other projects to attach, and attaches one", async () => {
      const customer = await makeCustomer(t);
      const piece = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(-48),
        status: 'completed',
      });
      const elsewhere = await book({
        customerId: customer.id,
        startTime: hoursFromNow(48),
        status: 'confirmed',
      });
      await t.prisma.project.update({
        where: { id: elsewhere.projectId },
        data: { title: 'פרפר' },
      });
      const read = async () =>
        (
          await t
            .http()
            .get(`/v1/projects/${piece.projectId}`)
            .set(bearer(owner))
            .expect(200)
        ).body;

      expect((await read()).attachable).toEqual([
        expect.objectContaining({
          id: elsewhere.id,
          kind: 'session',
          projectTitle: 'פרפר',
        }),
      ]);
      await t
        .http()
        .put(`/v1/projects/${piece.projectId}/appointments/${elsewhere.id}`)
        .set(bearer(owner))
        .expect(200);
      const after = await read();
      expect(after.attachable).toEqual([]);
      expect(after.timeline.map((a: { id: string }) => a.id)).toContain(
        elsewhere.id,
      );
    });

    it("refuses moving an appointment into another customer's project", async () => {
      const customer = await makeCustomer(t);
      const stranger = await makeCustomer(t);
      const mine = await book({
        customerId: customer.id,
        kind: 'consultation',
        startTime: hoursFromNow(48),
      });
      const theirs = await book({
        customerId: stranger.id,
        kind: 'consultation',
        startTime: hoursFromNow(48),
      });
      const res = await t
        .http()
        .put(`/v1/projects/${theirs.projectId}/appointments/${mine.id}`)
        .set(bearer(owner))
        .expect(400);
      expect(res.body.code).toBe('project_customer_mismatch');
    });

    it("lists the project's reschedules, newest first", async () => {
      const customer = await makeCustomer(t);
      const session = await book({
        customerId: customer.id,
        startTime: hoursFromNow(48),
        status: 'confirmed',
      });
      await patchAppointment(session.id, {
        startTime: hoursFromNow(72),
      }).expect(200);
      await patchAppointment(session.id, {
        startTime: hoursFromNow(96),
      }).expect(200);

      const details = (
        await t
          .http()
          .get(`/v1/projects/${session.projectId}`)
          .set(bearer(owner))
          .expect(200)
      ).body;
      expect(details.reschedules).toHaveLength(2);
      expect(details.reschedules[1].fromStart).toBe(session.startTime);
    });
  });

  describe('files (BC-072)', () => {
    it('shows the inspiration pictures and the payment receipts of a project, each once', async () => {
      const customer = await makeCustomer(t);
      const conversation = await makeConversation(t, customer.id);
      const project = await makeProject(t, customer.id, { title: 'ורד' });
      const file = (name: string, mime = 'image/jpeg', extra: object = {}) =>
        makeMessage(t, conversation.id, { type: 'image', body: '', mediaKey: `messages/w/${name}`, mediaName: name, mediaMime: mime, mediaWidth: 800, mediaHeight: 600, ...extra });
      const rose = await file('rose.jpg');
      const sketch = await file('sketch.png', 'image/png');
      const tagged = await file('arm.jpg');
      const receipt = await file('bit.jpg');
      const late = await makeMessage(t, conversation.id, { type: 'image', body: '' });
      const other = await file('other-project.jpg');
      const appointment = await makeAppointment(t, customer.id, {
        projectId: project.id,
        referenceImages: [`/v1/messages/${sketch.id}/media`, `/v1/messages/${rose.id}/media`],
        paymentReceiptUrl: `/v1/messages/${receipt.id}/media`,
      });
      await t.prisma.message.update({ where: { id: tagged.id }, data: { appointmentId: appointment.id, mediaCategory: 'inspiration' } });
      await t.prisma.bookingRequest.create({
        data: {
          customerId: customer.id,
          conversationId: conversation.id,
          projectId: project.id,
          kind: 'session',
          details: { description: 'ורד', references: ['messages/w/rose.jpg', 'messages/w/bit.jpg', `message:${late.id}`] },
        },
      });
      await t.prisma.payment.create({
        data: { projectId: project.id, appointmentId: appointment.id, kind: 'deposit', method: 'bit', amount: 300, status: 'pending_verification', receiptUrl: `/v1/messages/${receipt.id}/media` },
      });
      await makeAppointment(t, customer.id, { referenceImages: [`/v1/messages/${other.id}/media`] });

      const { files } = (await t.http().get(`/v1/projects/${project.id}`).set(bearer(owner)).expect(200)).body;
      expect(files.inspiration.map((f: { name: string }) => f.name)).toEqual(['rose.jpg', 'sketch.png', 'arm.jpg']);
      expect(files.inspiration[1]).toMatchObject({ mime: 'image/png', width: 800, height: 600, payment: null });
      expect(files.inspiration[0].downloadUrl).toContain('download=');
      expect(files.receipts).toEqual([
        expect.objectContaining({ name: 'bit.jpg', payment: { kind: 'deposit', status: 'pending_verification', amount: 300 } }),
      ]);

      // A picture whose file arrives later shows up then.
      await t.prisma.message.update({ where: { id: late.id }, data: { mediaKey: 'messages/w/late.jpg' } });
      const again = (await t.http().get(`/v1/projects/${project.id}`).set(bearer(owner)).expect(200)).body.files;
      expect(again.inspiration.map((f: { name: string }) => f.name)).toEqual(['rose.jpg', 'late.jpg', 'sketch.png', 'arm.jpg']);
    });
  });

  describe('lists', () => {
    it('lists the open projects of a customer', async () => {
      const customer = await makeCustomer(t);
      const open = await makeProject(t, customer.id, { title: 'פתוח' });
      await makeProject(t, customer.id, {
        title: 'סגור',
        stage: 'completed',
        completedAt: new Date(),
      });
      const res = (
        await t
          .http()
          .get('/v1/projects/open')
          .query({ customerId: customer.id })
          .set(bearer(owner))
          .expect(200)
      ).body;
      expect(res).toEqual([{ id: open.id, title: 'פתוח', stage: 'inquiry' }]);
    });

    it('lists each project of the pipeline with its stage and balance', async () => {
      const customer = await makeCustomer(t, { name: 'בדיקת פייפליין' });
      const project = await makeProject(t, customer.id, {
        stage: 'in_progress',
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'session',
        status: 'completed',
        finalPrice: 2000,
        startTime: new Date(Date.now() - 86_400_000),
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          kind: 'payment',
          method: 'cash',
          amount: 500,
          status: 'verified',
        },
      });
      const board = (
        await t
          .http()
          .get('/v1/projects/pipeline')
          .set(bearer(owner))
          .expect(200)
      ).body;
      expect(board.projects).toMatchObject([
        {
          customerName: 'בדיקת פייפליין',
          stage: 'in_progress',
          due: 1500,
          credit: 0,
        },
      ]);
    });
  });
});
