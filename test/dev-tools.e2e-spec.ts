import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Dev tools (e2e)', () => {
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

  const reset = (scope: string, as = owner) =>
    t.http().post('/v1/dev-tools/reset').set(bearer(as)).send({ scope });

  const seed = async () => {
    const customer = await t.prisma.customer.create({
      data: { name: 'דנה', phone: '972501234567' },
    });
    await t.prisma.conversation.create({
      data: { customerId: customer.id },
    });
    return customer;
  };

  it('reports that the tools are on', async () => {
    const res = await t
      .http()
      .get('/v1/dev-tools')
      .set(bearer(owner))
      .expect(200);
    expect(res.body).toEqual({ enabled: true });
  });

  it('wipes conversations and keeps the customer', async () => {
    await seed();
    await reset('conversations').expect(200);
    expect(await t.prisma.conversation.count()).toBe(0);
    expect(await t.prisma.customer.count()).toBe(1);
  });

  it('wipes customers together with what hangs off them', async () => {
    await seed();
    await reset('customers').expect(200);
    expect(await t.prisma.customer.count()).toBe(0);
    expect(await t.prisma.conversation.count()).toBe(0);
  });

  it('keeps the staff when everything is wiped', async () => {
    await reset('customers').expect(200);
    expect(await t.prisma.staff.count()).toBe(1);
  });

  it('refuses an unknown scope and a member who is not an admin', async () => {
    await reset('staff').expect(400);
    const staff = await addMember(t, owner, {
      name: 'אורי',
      email: 'uri@example.com',
    });
    await reset('customers', staff).expect(403);
  });
});
