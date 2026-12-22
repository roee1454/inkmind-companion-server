import { createHash } from 'node:crypto';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const verifier = 'v'.repeat(60);
const challenge = createHash('sha256').update(verifier).digest('base64url');

describe('MCP OAuth sign-in (e2e)', () => {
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

  const register = async () =>
    (
      await t
        .http()
        .post('/v1/oauth/register')
        .send({ client_name: 'Claude', redirect_uris: [REDIRECT] })
        .expect(201)
    ).body as { client_id: string };

  const params = (clientId: string) => ({
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'xyz',
  });

  const approve = async (clientId: string, as = owner, access?: string) => {
    const res = await t
      .http()
      .post('/v1/oauth/authorize/approve')
      .set(bearer(as))
      .send({ ...params(clientId), ...(access && { access }) })
      .expect(200);
    const url = new URL(res.body.redirectUrl);
    expect(url.searchParams.get('state')).toBe('xyz');
    return url.searchParams.get('code') as string;
  };

  const exchange = (clientId: string, code: string, v = verifier) =>
    t.http().post('/v1/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: v,
    });

  it('publishes discovery documents and points an unauthenticated MCP call at them', async () => {
    const meta = await t
      .http()
      .get('/.well-known/oauth-authorization-server')
      .expect(200);
    expect(meta.body.token_endpoint).toBe(
      'https://api.test.example/v1/oauth/token',
    );
    await t.http().get('/.well-known/oauth-protected-resource').expect(200);
    const res = await t.http().post('/v1/mcp').send({}).expect(401);
    expect(res.headers['www-authenticate']).toContain(
      'https://api.test.example/.well-known/oauth-protected-resource',
    );
  });

  it('serves the app icon at the host root and names it in the MCP server info', async () => {
    const icon = await t
      .http()
      .get('/favicon.ico')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(icon.headers['content-type']).toContain('image/png');
    expect(icon.body.subarray(1, 4).toString()).toBe('PNG');
    await t.http().get('/icon-512.png').expect(200);
    const { body: client } = await t
      .http()
      .post('/v1/oauth/register')
      .send({ redirect_uris: [REDIRECT] });
    const token = (
      await exchange(client.client_id, await approve(client.client_id)).expect(
        200,
      )
    ).body.access_token as string;
    const init = await t
      .http()
      .post('/v1/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${token}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 't', version: '1' },
        },
      })
      .expect(200);
    expect(init.body.result.serverInfo.icons[0].src).toBe(
      'https://api.test.example/icon-512.png?v=2',
    );
  });

  it('refuses a redirect address that is not https or local', async () => {
    await t
      .http()
      .post('/v1/oauth/register')
      .send({ redirect_uris: ['http://evil.example/cb'] })
      .expect(400);
  });

  it('serves the sign-in page only for a registered client and address', async () => {
    const { client_id } = await register();
    const q = new URLSearchParams({
      ...params(client_id),
      response_type: 'code',
    });
    const ok = await t.http().get(`/v1/oauth/authorize?${q}`).expect(200);
    expect(ok.text).toContain('Claude');
    expect(ok.text).toContain('/auth/google/start');
    expect(ok.text).not.toContain('/auth/code');
    q.set('redirect_uri', 'https://evil.example/cb');
    await t.http().get(`/v1/oauth/authorize?${q}`).expect(400);
  });

  it('sends a Google sign-in for an AI app back to its own page on the API', async () => {
    const start = await t
      .http()
      .post('/v1/auth/google/start')
      .send({ codeChallenge: challenge, returnTo: 'oauth' })
      .expect(200);
    const state = new URL(start.body.url as string).searchParams.get('state');
    t.google.identities.set('g-oauth', {
      sub: 'google-owner',
      email: owner.staff.email,
      emailVerified: true,
      picture: null,
      calendar: null,
      calendarGranted: false,
    });
    const cb = await t
      .http()
      .get(
        `/v1/auth/google/callback?code=g-oauth&state=${encodeURIComponent(state ?? '')}`,
      )
      .expect(302);
    const landed = new URL(cb.headers.location as string);
    expect(landed.origin + landed.pathname).toBe(
      'https://api.test.example/v1/oauth/authorize/return',
    );
    expect(landed.searchParams.get('code')).toEqual(expect.any(String));
    const page = await t.http().get('/v1/oauth/authorize/return').expect(200);
    expect(page.text).toContain('sessionStorage');
  });

  it('turns an approval into a working, listed and revocable MCP access token', async () => {
    const { client_id } = await register();
    const code = await approve(client_id);
    const res = await exchange(client_id, code).expect(200);
    expect(res.body.token_type).toBe('Bearer');
    const token = res.body.access_token as string;

    const rpc = await t
      .http()
      .post('/v1/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${token}`)
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      .expect(200);
    expect(rpc.body.result.tools.length).toBeGreaterThan(0);

    const list = await t.http().get('/v1/access-tokens').set(bearer(owner));
    expect(list.body[0].name).toMatch(/^Claude · /);
    // The consent decides the access; an approval that does not name one only looks.
    expect(list.body[0].access).toBe('read');
  });

  it('gives the token the access the member chose on the page, whatever the client asks for', async () => {
    const { client_id } = await register();
    const code = await approve(client_id, owner, 'staff');
    await exchange(client_id, code).expect(200);
    const list = await t.http().get('/v1/access-tokens').set(bearer(owner));
    expect(list.body[0].access).toBe('staff');

    await t
      .http()
      .post('/v1/oauth/authorize/approve')
      .set(bearer(owner))
      .send({ ...params(client_id), access: 'admin' })
      .expect(400);
  });

  it('is single-use and bound to the verifier', async () => {
    const { client_id } = await register();
    const code = await approve(client_id);
    await exchange(client_id, code, 'w'.repeat(60)).expect(400);
    await exchange(client_id, code).expect(200);
    const again = await exchange(client_id, code).expect(400);
    expect(again.body.error).toBe('invalid_grant');
  });

  it('lets only an admin approve', async () => {
    const { client_id } = await register();
    const artist = await addMember(t, owner, {
      name: 'Artist',
      email: 'artist@example.com',
      role: 'staff',
    });
    await t
      .http()
      .post('/v1/oauth/authorize/approve')
      .set(bearer(artist))
      .send(params(client_id))
      .expect(403);
    await t
      .http()
      .post('/v1/oauth/authorize/approve')
      .send(params(client_id))
      .expect(401);
  });
});
