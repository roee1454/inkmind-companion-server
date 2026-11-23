import {
  makeAppointment,
  makeConversation,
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

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);

describe('Customer overview and conversation project (e2e)', () => {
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

  const get = (url: string, as = owner) => t.http().get(url).set(bearer(as));

  async function customerWithMoney() {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id);
    const project = await makeProject(t, customer.id, {
      title: 'שרוול',
      stage: 'in_progress',
    });
    await makeAppointment(t, customer.id, {
      projectId: project.id,
      kind: 'session',
      status: 'completed',
      finalPrice: 2000,
      startTime: hoursFromNow(-48),
    });
    await t.prisma.payment.createMany({
      data: [
        {
          projectId: project.id,
          kind: 'deposit',
          method: 'bit',
          amount: 500,
          status: 'verified',
          receivedAt: new Date('2026-09-10T10:00:00Z'),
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
    return { customer, conversation, project };
  }

  it("shows the customer's projects and money, the same rows the board shows", async () => {
    const { customer, conversation, project } = await customerWithMoney();

    const { body } = await get(`/v1/customers/${customer.id}/overview`).expect(
      200,
    );

    expect(body.conversationId).toBe(conversation.id);
    expect(body.projects).toMatchObject([
      {
        projectId: project.id,
        title: 'שרוול',
        stage: 'in_progress',
        due: 1500,
        credit: 0,
        sessionsDone: 1,
      },
    ]);
    expect(body.payments).toHaveLength(2);
    expect(body.payments[0]).toMatchObject({ projectTitle: 'שרוול' });
    expect(body.totals).toEqual({
      paid: 500,
      due: 1500,
      credit: 0,
      awaitingVerification: 1,
    });
  });

  it("does not show an artist the money of a colleague's project", async () => {
    const artist = await addMember(t, owner, {
      name: 'נועה',
      email: 'noa@studio.test',
    });
    const { customer, project } = await customerWithMoney();
    await t.prisma.project.update({
      where: { id: project.id },
      data: { primaryStaffId: owner.staff.id },
    });
    // The artist talks to the customer, so the customer is theirs to open, but not this piece.
    await t.prisma.conversation.update({
      where: { customerId: customer.id },
      data: { assignedStaffId: artist.staff.id },
    });

    const { body } = await get(
      `/v1/customers/${customer.id}/overview`,
      artist,
    ).expect(200);

    expect(body.projects).toEqual([]);
    expect(body.payments).toEqual([]);
    expect(body.totals).toEqual({
      paid: 0,
      due: 0,
      credit: 0,
      awaitingVerification: 0,
    });
  });

  it('answers 404 for a customer that is not there', async () => {
    await get('/v1/customers/nope/overview').expect(404);
  });

  it("shows the conversation's active project: the soonest upcoming appointment wins", async () => {
    const customer = await makeCustomer(t);
    const conversation = await makeConversation(t, customer.id);
    const later = await makeProject(t, customer.id, {
      title: 'אחר',
      stage: 'booked',
    });
    const soon = await makeProject(t, customer.id, {
      title: 'קרוב',
      stage: 'booked',
    });
    await makeAppointment(t, customer.id, {
      projectId: later.id,
      kind: 'session',
      status: 'confirmed',
      startTime: hoursFromNow(500),
    });
    await makeAppointment(t, customer.id, {
      projectId: soon.id,
      kind: 'session',
      status: 'confirmed',
      startTime: hoursFromNow(50),
    });
    await makeProject(t, customer.id, {
      title: 'סגור',
      stage: 'completed',
      completedAt: new Date(),
    });

    const { body } = await get(
      `/v1/conversations/${conversation.id}/project`,
    ).expect(200);

    expect(body.active.project).toMatchObject({
      projectId: soon.id,
      title: 'קרוב',
    });
    expect(body.active.otherOpen).toBe(1);
  });

  it('answers an empty chip when nothing is open, and 404 for an unknown conversation', async () => {
    const customer = await makeCustomer(t);
    const conversation = await makeConversation(t, customer.id);
    expect(
      (await get(`/v1/conversations/${conversation.id}/project`).expect(200))
        .body,
    ).toEqual({ active: null });
    await get('/v1/conversations/nope/project').expect(404);
  });
});
