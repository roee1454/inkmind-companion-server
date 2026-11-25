import bcrypt from 'bcryptjs';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  loginAs,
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

  describe('bootstrap', () => {
    it('is needed until the first owner exists, then refuses', async () => {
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

      const again = await t
        .http()
        .post('/v1/auth/bootstrap')
        .send({ ...OWNER, email: 'other@studio.test' })
        .expect(409);
      expect(again.body.code).toBe('already_bootstrapped');
    });

    it('creates exactly one owner when two requests race', async () => {
      const results = await Promise.all([
        t.http().post('/v1/auth/bootstrap').send(OWNER),
        t
          .http()
          .post('/v1/auth/bootstrap')
          .send({ ...OWNER, email: 'second@studio.test' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await t.prisma.staff.count()).toBe(1);
    });

    it('validates input with field-level errors', async () => {
      const res = await t
        .http()
        .post('/v1/auth/bootstrap')
        .send({ name: '', email: 'nope', phone: '1', password: 'short' })
        .expect(400);
      expect(res.body.code).toBe('validation_failed');
      expect(
        res.body.errors.map((e: { path: string }) => e.path).sort(),
      ).toEqual(['email', 'name', 'password', 'phone']);
    });
  });

  describe('login and the guard', () => {
    it('signs in and serves /auth/me with the access token', async () => {
      await bootstrapOwner(t);
      const session = await loginAs(
        t,
        OWNER.email.toUpperCase(),
        OWNER.password,
      );
      const me = await t
        .http()
        .get('/v1/auth/me')
        .set(bearer(session))
        .expect(200);
      expect(me.body).toMatchObject({ email: OWNER.email, role: 'owner' });
    });

    it('answers a wrong password and an unknown email identically', async () => {
      await bootstrapOwner(t);
      const wrong = await t
        .http()
        .post('/v1/auth/login')
        .send({ email: OWNER.email, password: 'wrong-password' })
        .expect(401);
      const unknown = await t
        .http()
        .post('/v1/auth/login')
        .send({ email: 'ghost@studio.test', password: 'wrong-password' })
        .expect(401);
      expect(wrong.body).toMatchObject({ code: 'invalid_credentials' });
      expect({ ...unknown.body, instance: undefined }).toEqual({
        ...wrong.body,
        instance: undefined,
      });
    });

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

    it('verifies a legacy PocketBase bcrypt hash and upgrades it to argon2', async () => {
      const legacy = await bcrypt.hash('legacy-password-1', 10);
      await t.prisma.staff.create({
        data: {
          name: 'Old Hand',
          email: 'old@studio.test',
          passwordHash: legacy,
          role: 'staff',
        },
      });
      await loginAs(t, 'old@studio.test', 'legacy-password-1');
      const row = await t.prisma.staff.findUniqueOrThrow({
        where: { email: 'old@studio.test' },
      });
      expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
      await loginAs(t, 'old@studio.test', 'legacy-password-1');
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

  describe('password reset', () => {
    it('answers 204 for unknown emails and sends nothing', async () => {
      await t
        .http()
        .post('/v1/auth/password-reset/request')
        .send({ email: 'ghost@studio.test' })
        .expect(204);
      expect(t.mail.mails).toHaveLength(0);
    });

    it('mails a single-use link that changes the password and ends every session', async () => {
      const session = await bootstrapOwner(t);
      await t
        .http()
        .post('/v1/auth/password-reset/request')
        .send({ email: OWNER.email })
        .expect(204);
      const link = t.mail
        .assertSent({ to: OWNER.email })
        .link('reset-password');
      const token = link.searchParams.get('token');

      await t
        .http()
        .post('/v1/auth/password-reset/confirm')
        .send({ token, password: 'brand-new-password' })
        .expect(204);
      expect(
        (
          await t
            .http()
            .post('/v1/auth/password-reset/confirm')
            .send({ token, password: 'another-password-1' })
            .expect(400)
        ).body.code,
      ).toBe('reset_token_invalid');

      await t
        .http()
        .post('/v1/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);
      await t
        .http()
        .post('/v1/auth/login')
        .send({ email: OWNER.email, password: OWNER.password })
        .expect(401);
      await loginAs(t, OWNER.email, 'brand-new-password');
    });

    it('rejects an expired token and a made-up one', async () => {
      await bootstrapOwner(t);
      await t
        .http()
        .post('/v1/auth/password-reset/request')
        .send({ email: OWNER.email })
        .expect(204);
      const token = t.mail
        .assertSent({ to: OWNER.email })
        .link('reset-password')
        .searchParams.get('token');
      await t.prisma.passwordResetToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await t
        .http()
        .post('/v1/auth/password-reset/confirm')
        .send({ token, password: 'brand-new-password' })
        .expect(400);
      await t
        .http()
        .post('/v1/auth/password-reset/confirm')
        .send({ token: 'made-up', password: 'brand-new-password' })
        .expect(400);
    });
  });
  describe('web clients (refresh token as a cookie)', () => {
    const WEB_ORIGIN = 'http://localhost:8080';
    const setCookie = (res: { headers: Record<string, unknown> }) =>
      ((res.headers['set-cookie'] as string[] | undefined) ?? []).find((c) =>
        c.startsWith('inkmind_rt='),
      );
    const tokenIn = (cookie: string) => cookie.split(';')[0]!;
    const webLogin = async () => {
      await bootstrapOwner(t);
      return t
        .http()
        .post('/v1/auth/login')
        .set('X-Client', 'web')
        .send({ email: OWNER.email, password: OWNER.password })
        .expect(200);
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
      await bootstrapOwner(t);
      const res = await t
        .http()
        .post('/v1/auth/login')
        .send({ email: OWNER.email, password: OWNER.password })
        .expect(200);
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
