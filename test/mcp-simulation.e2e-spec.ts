import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('MCP simulation tools (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    process.env.SIMULATION_TOKEN = 'x'.repeat(40);
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(async () => {
    delete process.env.SIMULATION_TOKEN;
    await t.close();
  });

  const toolNames = async (as: SessionBody) => {
    const created = (
      await t
        .http()
        .post('/v1/access-tokens')
        .set(bearer(as))
        .send({ name: 'm' })
    ).body as { token: string };
    const res = await t
      .http()
      .post('/v1/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${created.token}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      .expect(200);
    return (res.body.result.tools as { name: string }[]).map((x) => x.name);
  };

  it('offers the simulation tools to an owner when the simulation is on', async () => {
    expect(await toolNames(owner)).toEqual(
      expect.arrayContaining([
        'simulate_customer_message',
        'get_simulated_conversation',
        'simulate_staff_confirm_booking',
      ]),
    );
  });
});
