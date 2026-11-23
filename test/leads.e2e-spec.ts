import { makeConversation, makeCustomer } from './helpers/factories.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Leads (e2e)', () => {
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

  const leads = (as = owner) =>
    t.http().get('/v1/leads').set(bearer(as)).expect(200);

  it('shows every customer with the state of their conversation, NEW when they have none', async () => {
    const withState = await makeCustomer(t, {
      name: 'דני',
      source: 'instagram',
      updatedAt: new Date('2026-06-01T00:00:00Z'),
    });
    const conversation = await makeConversation(t, withState.id, {
      state: 'AWAIT_PRICE_OFFER',
      assignedStaffId: owner.staff.id,
    });
    const bare = await makeCustomer(t, {
      name: 'נועה',
      updatedAt: new Date('2026-07-01T00:00:00Z'),
    });

    const { body } = await leads();
    expect(body.map((l: { id: string }) => l.id)).toEqual([
      bare.id,
      withState.id,
    ]);
    expect(body[0]).toMatchObject({
      conversationId: null,
      stage: 'NEW',
      assignedStaffId: null,
      name: 'נועה',
    });
    expect(body[1]).toMatchObject({
      conversationId: conversation.id,
      stage: 'AWAIT_PRICE_OFFER',
      assignedStaffId: owner.staff.id,
      source: 'instagram',
    });
  });

  it('shows an artist their own leads and the unassigned ones, admins everything', async () => {
    const artist = await addMember(t, owner, {
      name: 'Noa Artist',
      email: 'noa@studio.test',
    });
    const mine = await makeCustomer(t, { name: 'שלי' });
    await makeConversation(t, mine.id, { assignedStaffId: artist.staff.id });
    const unassignedWithConversation = await makeCustomer(t, {
      name: 'לא משויך',
    });
    await makeConversation(t, unassignedWithConversation.id);
    await makeCustomer(t, { name: 'ללא שיחה' });
    const theirs = await makeCustomer(t, { name: 'של המנהל' });
    await makeConversation(t, theirs.id, { assignedStaffId: owner.staff.id });

    const names = async (as: SessionBody) =>
      (await leads(as)).body.map((l: { name: string }) => l.name).sort();
    expect(await names(artist)).toEqual(['שלי', 'לא משויך', 'ללא שיחה'].sort());
    expect(await names(owner)).toHaveLength(4);
  });

  it('needs a token', async () => {
    await t.http().get('/v1/leads').expect(401);
  });
});
