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

describe('Analytics (e2e)', () => {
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

  const studio = (as: SessionBody, query = '?timeRange=all') =>
    t.http().get(`/v1/analytics/studio${query}`).set(bearer(as));

  it('needs a session', async () => {
    await t.http().get('/v1/analytics/studio').expect(401);
  });

  it('counts the deposit from the verified ledger payment, not from a flag', async () => {
    const customer = await makeCustomer(t, { source: 'instagram' });
    await makeConversation(t, customer.id, {
      state: 'AWAITING_APPOINTMENT',
      assignedStaffId: owner.staff.id,
    });
    const project = await makeProject(t, customer.id);
    const appointment = await makeAppointment(t, customer.id, {
      projectId: project.id,
      staffId: owner.staff.id,
      status: 'confirmed',
      depositAmount: 200,
      tattooDescription: 'ריאליזם',
    });
    await t.prisma.payment.createMany({
      data: [
        {
          projectId: project.id,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'other',
          amount: 200,
          status: 'verified',
        },
        {
          projectId: project.id,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'other',
          amount: 999,
          status: 'voided',
        },
      ],
    });

    const { body } = await studio(owner).expect(200);
    expect(body).toMatchObject({
      timeRange: 'all',
      totalLeads: 1,
      totalBookedCustomers: 1,
      totalRevenueIls: 200,
    });
    expect(body.artists[0]).toMatchObject({
      staffId: owner.staff.id,
      bookedCount: 1,
      revenueIls: 200,
    });
    expect(body.popularStyles[0].styleKey).toBe('realism');
  });

  it('defaults to the last 30 days and rejects an unknown range', async () => {
    const recent = await makeCustomer(t);
    await makeCustomer(t, { createdAt: new Date('2020-01-01T00:00:00Z') });
    expect(recent.id).toBeTruthy();
    const { body } = await studio(owner, '').expect(200);
    expect(body.timeRange).toBe('30d');
    expect(body.totalLeads).toBe(1);
    await studio(owner, '?timeRange=forever').expect(400);
  });

  it("limits an artist's appointment numbers to their own", async () => {
    const artist = await addMember(t, owner, {
      name: 'מאיה',
      email: 'maya@example.com',
      role: 'staff',
    });
    const customer = await makeCustomer(t);
    await makeAppointment(t, customer.id, {
      staffId: owner.staff.id,
      status: 'cancelled',
    });
    const ownersView = await studio(owner).expect(200);
    const artistsView = await studio(artist).expect(200);
    expect(ownersView.body.health.cancelledAppointmentsCount).toBe(1);
    expect(artistsView.body.health.cancelledAppointmentsCount).toBe(0);
  });
});
