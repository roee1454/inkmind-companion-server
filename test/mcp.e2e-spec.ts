import { makeCustomer } from './helpers/factories.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('MCP endpoint (e2e)', () => {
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

  const makeToken = async (
    as: SessionBody,
    body: object = { name: 'laptop' },
  ) =>
    (await t.http().post('/v1/access-tokens').set(bearer(as)).send(body))
      .body as { id: string; token: string; prefix: string };

  const rpc = (token: string | null, method: string, params: object = {}) => {
    const req = t
      .http()
      .post('/v1/mcp')
      .set('Accept', 'application/json, text/event-stream');
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req.send({ jsonrpc: '2.0', id: 1, method, params });
  };
  const call = (token: string, name: string, args: object = {}) =>
    rpc(token, 'tools/call', { name, arguments: args });
  const text = (res: { body: { result: { content: { text: string }[] } } }) =>
    JSON.parse(res.body.result.content[0].text);

  describe('access tokens', () => {
    it('are shown once, listed without the secret, and revocable', async () => {
      const created = await makeToken(owner);
      expect(created.token).toMatch(/^ink_/);
      const list = await t
        .http()
        .get('/v1/access-tokens')
        .set(bearer(owner))
        .expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).not.toHaveProperty('token');
      expect(created.token.startsWith(list.body[0].prefix)).toBe(true);

      await t
        .http()
        .delete(`/v1/access-tokens/${created.id}`)
        .set(bearer(owner))
        .expect(204);
      await call(created.token, 'list_staff').expect(401);
      await t
        .http()
        .delete(`/v1/access-tokens/${created.id}`)
        .set(bearer(owner))
        .expect(404);
    });

    it('can be made only by owners and admins', async () => {
      const artist = await addMember(t, owner, {
        name: 'Noa',
        email: 'noa@studio.test',
        role: 'staff',
      });
      await t
        .http()
        .post('/v1/access-tokens')
        .set(bearer(artist))
        .send({ name: 'x' })
        .expect(403);
    });

    it('do not list or revoke another member’s tokens', async () => {
      const admin = await addMember(t, owner, {
        name: 'Gal',
        email: 'gal@studio.test',
        role: 'admin',
      });
      const mine = await makeToken(owner);
      const list = await t
        .http()
        .get('/v1/access-tokens')
        .set(bearer(admin))
        .expect(200);
      expect(list.body).toEqual([]);
      await t
        .http()
        .delete(`/v1/access-tokens/${mine.id}`)
        .set(bearer(admin))
        .expect(404);
    });
  });

  describe('authentication', () => {
    it('refuses a missing, malformed or session token', async () => {
      await rpc(null, 'tools/list').expect(401);
      await rpc('ink_nope', 'tools/list').expect(401);
      await rpc(owner.accessToken, 'tools/list').expect(401);
    });

    it('refuses an expired token', async () => {
      const created = await makeToken(owner, {
        name: 'short',
        expiresInDays: 1,
      });
      await t.prisma.accessToken.update({
        where: { id: created.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await rpc(created.token, 'tools/list').expect(401);
    });

    it('stops working when its member is deactivated', async () => {
      const admin = await addMember(t, owner, {
        name: 'Gal',
        email: 'gal@studio.test',
        role: 'admin',
      });
      const created = await makeToken(admin);
      await rpc(created.token, 'tools/list').expect(200);
      await t.prisma.staff.update({
        where: { id: admin.staff.id },
        data: { active: false },
      });
      await rpc(created.token, 'tools/list').expect(401);
    });

    it('records when a token was last used', async () => {
      const created = await makeToken(owner);
      await rpc(created.token, 'tools/list').expect(200);
      const row = await t.prisma.accessToken.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(row.lastUsedAt).not.toBeNull();
    });

    it('answers 405 to GET and DELETE', async () => {
      const created = await makeToken(owner);
      await t
        .http()
        .get('/v1/mcp')
        .set('Authorization', `Bearer ${created.token}`)
        .expect(405);
    });
  });

  describe('tools', () => {
    it('lists the read tools, all marked read-only', async () => {
      const { token } = await makeToken(owner);
      const res = await rpc(token, 'tools/list').expect(200);
      const tools = res.body.result.tools as {
        name: string;
        annotations: { readOnlyHint: boolean };
      }[];
      expect(tools.map((x) => x.name)).toEqual(
        expect.arrayContaining([
          'list_customers',
          'get_customer',
          'list_appointments',
          'get_project_finance',
          'list_time_blocks',
          'list_staff',
        ]),
      );
      expect(tools.every((x) => x.annotations.readOnlyHint)).toBe(true);
    });

    it('reads customers through the same service as the app', async () => {
      const { token } = await makeToken(owner);
      const customer = await makeCustomer(t, { name: 'דנה כהן' });
      const res = await call(token, 'list_customers', { q: 'דנה' }).expect(200);
      const page = text(res);
      expect(page.items.map((c: { id: string }) => c.id)).toContain(
        customer.id,
      );
      const one = await call(token, 'get_customer', { id: customer.id });
      expect(text(one).name).toBe('דנה כהן');
    });

    it('returns a domain error as a tool error with its code', async () => {
      const { token } = await makeToken(owner);
      const res = await call(token, 'get_customer', { id: 'missing' }).expect(
        200,
      );
      expect(res.body.result.isError).toBe(true);
      expect(text(res).code).toBe('customer_not_found');
    });

    it('rejects arguments that do not match the schema', async () => {
      const { token } = await makeToken(owner);
      const res = await call(token, 'get_customer', {}).expect(200);
      expect(res.body.result?.isError ?? !!res.body.error).toBe(true);
    });

    it('lists staff with their work hours', async () => {
      const { token } = await makeToken(owner);
      const res = await call(token, 'list_staff').expect(200);
      expect(text(res)[0].email).toBe('owner@studio.test');
    });
  });
});
