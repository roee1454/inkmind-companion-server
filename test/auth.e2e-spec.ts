import {
  bearer,
  bootstrapOwner,
  createTestApp,
  OWNER,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';

describe('Auth (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => resetDatabase(t));
  afterAll(() => t.close());

  describe('bootstrap status', () => {
    it('is needed until the first owner exists', async () => {
      expect(
        (await t.http().get('/v1/auth/bootstrap-status').expect(200)).body,
      ).toEqual({ needsBootstrap: true });
      const session = await bootstrapOwner(t);
      expect(session.staff).toMatchObject({
        email: OWNER.email,
        role: 'owner',
        isAdmin: true,
      });
      expect(
        (await t.http().get('/v1/auth/bootstrap-status').expect(200)).body,
      ).toEqual({ needsBootstrap: false });
    });

    it('has no code sign-in routes any more', async () => {
      for (const path of ['code', 'code/verify', 'bootstrap', 'bootstrap/code'])
        await t.http().post(`/v1/auth/${path}`).send({}).expect(404);
    });
  });

  describe('the guard', () => {
    it('rejects missing and malformed tokens on protected routes', async () => {
      expect((await t.http().get('/v1/auth/me').expect(401)).body.code).toBe(
        'unauthorized',
      );
      expect(
        (
          await t
            .http()
            .get('/v1/auth/me')
            .set('Authorization', 'Bearer garbage')
            .expect(401)
        ).body.code,
      ).toBe('token_invalid');
      expect((await t.http().get('/v1/staff').expect(401)).body.code).toBe(
        'unauthorized',
      );
    });

    it('rejects the token of a deactivated account immediately', async () => {
      const session = await bootstrapOwner(t);
      await t.prisma.staff.update({
        where: { id: session.staff.id },
        data: { active: false },
      });
      expect(
        (await t.http().get('/v1/auth/me').set(bearer(session)).expect(401))
          .body.code,
      ).toBe('account_inactive');
    });

    it('refuses to refresh a deactivated account even when its tokens were never revoked', async () => {
      const session = await bootstrapOwner(t);
      await t.prisma.staff.update({
        where: { id: session.staff.id },
        data: { active: false },
      });
      const res = await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);
      expect(res.body.code).toBe('account_inactive');
    });
  });

  describe('refresh tokens', () => {
    it('rotates: the old token stops working and a new pair works', async () => {
      const first = await bootstrapOwner(t);
      const second = (
        await t
          .http()
          .post('/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body;
      expect(second.refreshToken).not.toBe(first.refreshToken);
      await t.http().get('/v1/auth/me').set(bearer(second)).expect(200);
      expect(
        (
          await t
            .http()
            .post('/v1/auth/refresh')
            .send({ refreshToken: first.refreshToken })
            .expect(401)
        ).body.code,
      ).toBe('refresh_invalid');
    });

    it('revokes the whole family when a spent token is replayed after the grace window', async () => {
      const first = await bootstrapOwner(t);
      const second = (
        await t
          .http()
          .post('/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body;
      await t.prisma.refreshToken.updateMany({
        where: { revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - 60_000) },
      });

      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      // The thief's replay also killed the legitimate holder's newest token.
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: second.refreshToken })
        .expect(401);
    });

    it('treats a replay inside the grace window as a retry, not theft', async () => {
      const first = await bootstrapOwner(t);
      const second = (
        await t
          .http()
          .post('/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken })
          .expect(200)
      ).body;
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: second.refreshToken })
        .expect(200);
    });

    it('lets only one of two concurrent refreshes win', async () => {
      const first = await bootstrapOwner(t);
      const results = await Promise.all([
        t
          .http()
          .post('/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken }),
        t
          .http()
          .post('/v1/auth/refresh')
          .send({ refreshToken: first.refreshToken }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    });

    it('logout ends the session and is idempotent', async () => {
      const session = await bootstrapOwner(t);
      await t
        .http()
        .post('/v1/auth/logout')
        .send({ refreshToken: session.refreshToken })
        .expect(204);
      await t
        .http()
        .post('/v1/auth/logout')
        .send({ refreshToken: session.refreshToken })
        .expect(204);
      await t
        .http()
        .post('/v1/auth/logout')
        .send({ refreshToken: 'never-issued' })
        .expect(204);
      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);
    });

    it('stores only a hash of the refresh token', async () => {
      const session = await bootstrapOwner(t);
      const rows = await t.prisma.refreshToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.tokenHash).not.toContain(session.refreshToken);
    });
  });

  describe('web clients (refresh token as a cookie)', () => {
    const WEB_ORIGIN = 'http://localhost:8080';
    const setCookie = (res: { headers: Record<string, unknown> }) =>
      ((res.headers['set-cookie'] as string[] | undefined) ?? []).find((c) =>
        c.startsWith('inkmind_rt='),
      );
    const tokenIn = (cookie: string) => cookie.split(';')[0]!;
    /** A web sign-in: the invite link is the one public route left that signs in without Google. */
    const webLogin = async () => {
      const owner = await bootstrapOwner(t);
      const created = await t
        .http()
        .post('/v1/staff')
        .set(bearer(owner))
        .send({ name: 'Noa', email: 'noa@studio.test', role: 'staff' })
        .expect(201);
      const token = new URL(created.body.inviteUrl).searchParams.get('token');
      return t
        .http()
        .post('/v1/auth/invite/accept')
        .set('X-Client', 'web')
        .send({ token, phone: '0509999999' })
        .expect(201);
    };

    it('sets an httpOnly strict cookie on the auth routes and keeps the token out of the body', async () => {
      const res = await webLogin();
      const cookie = setCookie(res)!;
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Strict');
      expect(cookie).toContain('Path=/v1/auth');
      expect(cookie).not.toContain('Secure');
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body).not.toHaveProperty('refreshToken');
    });

    it('refreshes from the cookie alone and rotates it', async () => {
      const first = setCookie(await webLogin())!;
      const res = await t
        .http()
        .post('/v1/auth/refresh')
        .set('X-Client', 'web')
        .set('Cookie', tokenIn(first))
        .send({})
        .expect(200);
      expect(res.body).not.toHaveProperty('refreshToken');
      const second = setCookie(res)!;
      expect(tokenIn(second)).not.toBe(tokenIn(first));
      await t.http().get('/v1/auth/me').set(bearer(res.body)).expect(200);
    });

    it('never reads the cookie without the web header, so a cross-site form cannot spend it', async () => {
      const cookie = setCookie(await webLogin())!;
      const res = await t
        .http()
        .post('/v1/auth/refresh')
        .set('Cookie', tokenIn(cookie))
        .send({})
        .expect(400);
      expect(res.body.code).toBe('refresh_token_required');
    });

    it('answers 401 when a web client has no cookie', async () => {
      const res = await t
        .http()
        .post('/v1/auth/refresh')
        .set('X-Client', 'web')
        .send({})
        .expect(401);
      expect(res.body.code).toBe('refresh_invalid');
    });

    it('logout clears the cookie and ends the session', async () => {
      const cookie = setCookie(await webLogin())!;
      const res = await t
        .http()
        .post('/v1/auth/logout')
        .set('X-Client', 'web')
        .set('Cookie', tokenIn(cookie))
        .send({})
        .expect(204);
      expect(setCookie(res)).toMatch(/inkmind_rt=;.*Expires=Thu, 01 Jan 1970/);
      await t
        .http()
        .post('/v1/auth/refresh')
        .set('X-Client', 'web')
        .set('Cookie', tokenIn(cookie))
        .send({})
        .expect(401);
    });

    it('leaves mobile clients as they were: the token is in the body and there is no cookie', async () => {
      const owner = await bootstrapOwner(t);
      const created = await t
        .http()
        .post('/v1/staff')
        .set(bearer(owner))
        .send({ name: 'Noa', email: 'noa@studio.test', role: 'staff' })
        .expect(201);
      const token = new URL(created.body.inviteUrl).searchParams.get('token');
      const res = await t
        .http()
        .post('/v1/auth/invite/accept')
        .send({ token, phone: '0509999999' })
        .expect(201);
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(setCookie(res)).toBeUndefined();
    });

    it('allows only the web origin, with credentials', async () => {
      const allowed = await t
        .http()
        .options('/v1/auth/refresh')
        .set('Origin', WEB_ORIGIN)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'x-client,content-type');
      expect(allowed.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');
      expect(allowed.headers['access-control-allow-headers']).toMatch(
        /X-Client/i,
      );
      const other = await t
        .http()
        .options('/v1/auth/refresh')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(other.headers['access-control-allow-origin']).not.toBe(
        'https://evil.example',
      );
    });
  });
});
