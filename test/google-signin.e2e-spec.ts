import { createHash, randomBytes } from 'node:crypto';
import type { GoogleSignInResult } from '../src/integrations/google-calendar/google-calendar.api.js';
import {
  OWNER,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

type Identity = Omit<GoogleSignInResult, 'nonce'>;

const person = (over: Partial<Identity> = {}): Identity => ({
  sub: 'google-owner',
  email: OWNER.email,
  emailVerified: true,
  picture: null,
  calendar: null,
  calendarGranted: over.calendar != null,
  ...over,
});

describe('Sign-in with Google (e2e)', () => {
  let t: TestApp;
  let n = 0;

  beforeAll(async () => {
    process.env.OWNER_EMAIL = 'founder@studio.test';
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.google.reset();
  });
  afterAll(async () => {
    delete process.env.OWNER_EMAIL;
    await t.close();
  });

  const pkce = () => {
    const verifier = randomBytes(32).toString('base64url');
    return {
      verifier,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
    };
  };

  /** Runs the consent round trip and returns what the app's `/auth/google` page receives. */
  async function consent(
    identity: Identity,
    nonce?: string,
    returnTo: 'web' | 'app' = 'web',
  ) {
    const { verifier, challenge } = pkce();
    const start = await t
      .http()
      .post('/v1/auth/google/start')
      .send({ codeChallenge: challenge, returnTo })
      .expect(200);
    const state = new URL(start.body.url as string).searchParams.get('state');
    if (nonce !== undefined) t.google.lastNonce = nonce;
    const googleCode = `g-${++n}`;
    t.google.identities.set(googleCode, identity);
    const cb = await t
      .http()
      .get(
        `/v1/auth/google/callback?code=${googleCode}&state=${encodeURIComponent(state ?? '')}`,
      )
      .expect(302);
    const landed = new URL(cb.headers.location as string);
    if (returnTo === 'web') expect(landed.pathname).toBe('/auth/google');
    else expect(landed.protocol + landed.host).toBe('inkmind-auth:google');
    return {
      code: landed.searchParams.get('code'),
      error: landed.searchParams.get('error'),
      verifier,
    };
  }

  const exchange = (code: string | null, codeVerifier: string) =>
    t.http().post('/v1/auth/google/exchange').send({ code, codeVerifier });

  async function signIn(identity: Identity): Promise<SessionBody> {
    const { code, error, verifier } = await consent(identity);
    expect(error).toBeNull();
    const res = await exchange(code, verifier).expect(200);
    return res.body as SessionBody;
  }

  it('signs in a member found by address, then by the pinned Google id even after the address changes', async () => {
    const owner = await bootstrapOwner(t);
    const first = await signIn(person());
    expect(first.staff.id).toBe(owner.staff.id);
    const row = await t.prisma.staff.findUniqueOrThrow({
      where: { id: owner.staff.id },
    });
    expect(row.googleSub).toBe('google-owner');

    const again = await signIn(person({ email: 'renamed@gmail.com' }));
    expect(again.staff.id).toBe(owner.staff.id);
    await t.http().get('/v1/auth/me').set(bearer(again)).expect(200);
  });

  it('refuses an address that is not on the team, and creates nothing', async () => {
    await bootstrapOwner(t);
    const { code, error } = await consent(
      person({ sub: 'stranger', email: 'stranger@gmail.com' }),
    );
    expect(code).toBeNull();
    expect(error).toBe('not_invited');
    expect(await t.prisma.staff.count()).toBe(1);
  });

  it('refuses an address Google has not verified', async () => {
    await bootstrapOwner(t);
    expect((await consent(person({ emailVerified: false }))).error).toBe(
      'email_not_verified',
    );
  });

  it('accepts an invite on the invitee’s first Google sign-in', async () => {
    const owner = await bootstrapOwner(t);
    const created = await t
      .http()
      .post('/v1/staff')
      .set(bearer(owner))
      .send({ name: 'מאיה', email: 'maya@example.com', role: 'staff' })
      .expect(201);
    const maya = await signIn(
      person({ sub: 'google-maya', email: 'maya@example.com' }),
    );
    expect(maya.staff.id).toBe(created.body.staff.id);
    expect(maya.staff.name).toBe('מאיה');
    const listed = await t
      .http()
      .get(`/v1/staff/${maya.staff.id}`)
      .set(bearer(owner))
      .expect(200);
    expect(listed.body).toMatchObject({
      invitePending: false,
      googleLinked: true,
    });
  });

  it('refuses an expired invite', async () => {
    const owner = await bootstrapOwner(t);
    const created = await t
      .http()
      .post('/v1/staff')
      .set(bearer(owner))
      .send({ name: 'מאיה', email: 'maya@example.com', role: 'staff' })
      .expect(201);
    await t.prisma.staff.update({
      where: { id: created.body.staff.id as string },
      data: { inviteTokenExpiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await consent(person({ sub: 'google-maya', email: 'maya@example.com' })))
        .error,
    ).toBe('invite_expired');
  });

  it('refuses a deactivated member', async () => {
    const owner = await bootstrapOwner(t);
    await signIn(person());
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { active: false },
    });
    expect((await consent(person())).error).toBe('account_inactive');
  });

  it('refuses a second Google account with a pinned member’s address until an admin releases the pin', async () => {
    const owner = await bootstrapOwner(t);
    const session = await signIn(person());
    expect((await consent(person({ sub: 'google-other' }))).error).toBe(
      'google_account_mismatch',
    );

    const released = await t
      .http()
      .delete(`/v1/staff/${owner.staff.id}/google-link`)
      .set(bearer(session))
      .expect(200);
    expect(released.body.googleLinked).toBe(false);
    expect((await signIn(person({ sub: 'google-other' }))).staff.id).toBe(
      owner.staff.id,
    );
  });

  it('only admins release a Google account', async () => {
    const owner = await bootstrapOwner(t);
    await t
      .http()
      .post('/v1/staff')
      .set(bearer(owner))
      .send({ name: 'מאיה', email: 'maya@example.com', role: 'staff' })
      .expect(201);
    const maya = await signIn(
      person({ sub: 'google-maya', email: 'maya@example.com' }),
    );
    await t
      .http()
      .delete(`/v1/staff/${owner.staff.id}/google-link`)
      .set(bearer(maya))
      .expect(403);
  });

  it('creates the owner of an empty studio from OWNER_EMAIL, with no name or phone yet', async () => {
    expect(
      (await consent(person({ sub: 'g-x', email: 'someone@gmail.com' }))).error,
    ).toBe('not_set_up');
    const founder = await signIn(
      person({ sub: 'google-founder', email: 'founder@studio.test' }),
    );
    expect(founder.staff).toMatchObject({
      role: 'owner',
      email: 'founder@studio.test',
      name: '',
      phone: null,
    });
    const status = await t.http().get('/v1/auth/bootstrap-status').expect(200);
    expect(status.body.needsBootstrap).toBe(false);
  });

  it('saves the calendar the consent brought, and keeps one already connected', async () => {
    const owner = await bootstrapOwner(t);
    const tokens = (refresh: string) => ({
      accessToken: `a-${refresh}`,
      refreshToken: refresh,
      expiresAt: new Date(Date.now() + 3_600_000),
      email: OWNER.email,
      picture: null,
    });
    await signIn(person({ calendar: tokens('first') }));
    const saved = await t.prisma.googleCredential.findUniqueOrThrow({
      where: { staffId: owner.staff.id },
    });
    expect(saved.googleAccountEmail).toBe(OWNER.email);

    await signIn(person({ calendar: tokens('second') }));
    const kept = await t.prisma.googleCredential.findUniqueOrThrow({
      where: { staffId: owner.staff.id },
    });
    expect(kept.refreshToken).toBe(saved.refreshToken);
  });

  it('asks once more with the consent screen when the calendar was granted before and came back without a refresh token', async () => {
    const owner = await bootstrapOwner(t);
    const { verifier, challenge } = pkce();
    const start = await t
      .http()
      .post('/v1/auth/google/start')
      .send({ codeChallenge: challenge, returnTo: 'web' })
      .expect(200);
    const firstState = new URL(start.body.url as string).searchParams.get(
      'state',
    );
    t.google.identities.set('g-again-1', person({ calendarGranted: true }));
    const first = await t
      .http()
      .get(
        `/v1/auth/google/callback?code=g-again-1&state=${encodeURIComponent(firstState ?? '')}`,
      )
      .expect(302);
    const again = new URL(first.headers.location as string);
    expect(again.host).toBe('accounts.google.com');
    expect(again.searchParams.get('prompt')).toBe('consent');
    expect(again.searchParams.get('login_hint')).toBe(OWNER.email);

    t.google.identities.set(
      'g-again-2',
      person({
        calendar: {
          accessToken: 'a',
          refreshToken: 'fresh',
          expiresAt: new Date(Date.now() + 3_600_000),
          email: OWNER.email,
          picture: null,
        },
      }),
    );
    const second = await t
      .http()
      .get(
        `/v1/auth/google/callback?code=g-again-2&state=${encodeURIComponent(again.searchParams.get('state') ?? '')}`,
      )
      .expect(302);
    const landed = new URL(second.headers.location as string);
    expect(landed.pathname).toBe('/auth/google');
    await exchange(landed.searchParams.get('code'), verifier).expect(200);
    expect(
      await t.prisma.googleCredential.count({
        where: { staffId: owner.staff.id },
      }),
    ).toBe(1);
  });

  it('does not ask a third time when the second consent still brings no refresh token', async () => {
    await bootstrapOwner(t);
    const { verifier, challenge } = pkce();
    const start = await t
      .http()
      .post('/v1/auth/google/start')
      .send({ codeChallenge: challenge, returnTo: 'web' })
      .expect(200);
    let state = new URL(start.body.url as string).searchParams.get('state');
    let landed: URL | null = null;
    for (const code of ['g-twice-1', 'g-twice-2']) {
      t.google.identities.set(code, person({ calendarGranted: true }));
      const cb = await t
        .http()
        .get(
          `/v1/auth/google/callback?code=${code}&state=${encodeURIComponent(state ?? '')}`,
        )
        .expect(302);
      landed = new URL(cb.headers.location as string);
      state = landed.searchParams.get('state');
    }
    expect(landed?.pathname).toBe('/auth/google');
    await exchange(landed?.searchParams.get('code') ?? null, verifier).expect(
      200,
    );
  });

  it('signs in without a calendar when the box was unticked', async () => {
    const owner = await bootstrapOwner(t);
    await signIn(person({ calendar: null }));
    expect(
      await t.prisma.googleCredential.count({
        where: { staffId: owner.staff.id },
      }),
    ).toBe(0);
  });

  it('sends the phone apps back through their own scheme', async () => {
    await bootstrapOwner(t);
    const { code, error, verifier } = await consent(person(), undefined, 'app');
    expect(error).toBeNull();
    await exchange(code, verifier).expect(200);
    const refused = await consent(
      person({ sub: 'x', email: 'x@gmail.com' }),
      undefined,
      'app',
    );
    expect(refused.error).toBe('not_invited');
  });

  describe('the handoff code', () => {
    it('works once, and only with the verifier of its start', async () => {
      await bootstrapOwner(t);
      const { code, verifier } = await consent(person());
      await exchange(code, pkce().verifier).expect(401);
      await exchange(code, verifier).expect(200);
      const reused = await exchange(code, verifier).expect(401);
      expect(reused.body.code).toBe('google_handoff_invalid');
    });

    it('expires after a minute', async () => {
      await bootstrapOwner(t);
      const { code, verifier } = await consent(person());
      await t.prisma.authHandoff.updateMany({
        data: { expiresAt: new Date(Date.now() - 1) },
      });
      await exchange(code, verifier).expect(401);
    });

    it('gives a web client its refresh token as a cookie', async () => {
      await bootstrapOwner(t);
      const { code, verifier } = await consent(person());
      const res = await exchange(code, verifier)
        .set('X-Client', 'web')
        .expect(200);
      expect(res.body.refreshToken).toBeUndefined();
      expect(String(res.headers['set-cookie'])).toMatch(/inkmind_rt=/);
    });
  });

  describe('the round trip', () => {
    it('refuses a forged or missing state, and an ID token with another nonce', async () => {
      await bootstrapOwner(t);
      t.google.identities.set('g-forged', person());
      const forged = await t
        .http()
        .get('/v1/auth/google/callback?code=g-forged&state=abc.def')
        .expect(302);
      expect(forged.headers.location).toMatch(/error=invalid_state/);
      expect((await consent(person(), 'another-nonce')).error).toBe(
        'invalid_state',
      );
    });

    it('reports a cancelled consent and a failed exchange', async () => {
      const cancelled = await t
        .http()
        .get('/v1/auth/google/callback?error=access_denied')
        .expect(302);
      expect(cancelled.headers.location).toBe(
        'http://localhost:3000/auth/google?error=cancelled',
      );
      const { challenge } = pkce();
      const start = await t
        .http()
        .post('/v1/auth/google/start')
        .send({ codeChallenge: challenge })
        .expect(200);
      const state =
        new URL(start.body.url as string).searchParams.get('state') ?? '';
      const failed = await t
        .http()
        .get(
          `/v1/auth/google/callback?code=unknown&state=${encodeURIComponent(state)}`,
        )
        .expect(302);
      expect(failed.headers.location).toMatch(/error=google_error/);
    });

    it('validates the challenge and answers 503 when Google sign-in is not configured', async () => {
      await t
        .http()
        .post('/v1/auth/google/start')
        .send({ codeChallenge: 'short' })
        .expect(400);
      t.google.signInConfigured = false;
      const res = await t
        .http()
        .post('/v1/auth/google/start')
        .send({ codeChallenge: pkce().challenge })
        .expect(503);
      expect(res.body.code).toBe('google_signin_not_configured');
    });
  });
});
