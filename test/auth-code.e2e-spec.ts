import { pngImage } from './helpers/images.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  mailedCode,
  OWNER,
  resetDatabase,
  signInWithCode,
  type TestApp,
} from './helpers/test-app.js';

describe('Sign in with a code (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => resetDatabase(t));
  afterAll(() => t.close());

  const ask = (email: string) => t.http().post('/v1/auth/code').send({ email });
  const verify = (email: string, code: string) =>
    t.http().post('/v1/auth/code/verify').send({ email, code });
  const wrongCodeFor = (right: string) =>
    right === '000000' ? '111111' : '000000';

  it('signs in with the mailed code and serves /auth/me', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    const asked = await ask(OWNER.email.toUpperCase()).expect(202);
    expect(asked.body).toEqual({ resendAfterSeconds: 60 });
    const session = (
      await verify(OWNER.email, mailedCode(t, OWNER.email)).expect(200)
    ).body;
    const me = await t
      .http()
      .get('/v1/auth/me')
      .set(bearer(session))
      .expect(200);
    expect(me.body).toMatchObject({ email: OWNER.email, role: 'owner' });
    expect(session.refreshToken).toEqual(expect.any(String));
  });

  describe('the code mail', () => {
    const codeMail = async () => {
      t.mail.clear();
      await ask(OWNER.email).expect(202);
      return t.mail.assertSent({ to: OWNER.email, subject: /קוד ההתחברות/ });
    };

    it('is sent by INKMIND, right-to-left, with the app logo inline and the automatic-mail notice', async () => {
      await bootstrapOwner(t);
      const mail = await codeMail();
      expect(mail.from.name).toBe('INKMIND');
      expect(String(mail.html)).toContain('dir="rtl"');
      expect(String(mail.html)).toContain('src="cid:logo"');
      expect(mail.text).toContain('הודעה זו נשלחה אוטומטית');
      expect(mail.attachments).toMatchObject([
        { cid: 'logo', disposition: 'inline', contentType: 'image/png' },
      ]);
    });

    it("carries the studio's own logo once it uploaded one", async () => {
      const owner = await bootstrapOwner(t);
      const logo = pngImage(7);
      await t
        .http()
        .put('/v1/settings/studio/logo')
        .set(bearer(owner))
        .attach('file', logo, 'logo.png')
        .expect(200);
      const mail = await codeMail();
      expect(mail.attachments).toHaveLength(1);
      expect(Buffer.from(mail.attachments[0].content).equals(logo)).toBe(true);
    });
  });

  it('works once: the same code does not sign in twice', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    const code = mailedCode(t, OWNER.email);
    await verify(OWNER.email, code).expect(200);
    expect((await verify(OWNER.email, code).expect(401)).body.code).toBe(
      'code_invalid',
    );
  });

  it('keeps only the newest code after a resend', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    const first = mailedCode(t, OWNER.email);
    // The resend wait is 60 s, so age the first code instead of sleeping.
    await t.prisma.loginCode.updateMany({
      data: { createdAt: new Date(Date.now() - 120_000) },
    });
    await ask(OWNER.email).expect(202);
    const second = mailedCode(t, OWNER.email);
    expect(second).not.toBe(first);
    await verify(OWNER.email, first).expect(401);
    await verify(OWNER.email, second).expect(200);
  });

  it('kills a code after five wrong guesses, even if the next one is right', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    const code = mailedCode(t, OWNER.email);
    for (let i = 0; i < 5; i++)
      await verify(OWNER.email, wrongCodeFor(code)).expect(401);
    expect((await verify(OWNER.email, code).expect(401)).body.code).toBe(
      'code_invalid',
    );
  });

  it('rejects an expired code', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    await t.prisma.loginCode.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await verify(OWNER.email, mailedCode(t, OWNER.email)).expect(401);
  });

  it('stores a keyed hash, never the code', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    const code = mailedCode(t, OWNER.email);
    const row = await t.prisma.loginCode.findFirstOrThrow();
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.codeHash).not.toContain(code);
  });

  it('answers an unknown address like a known one and mails nothing to it', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    const known = await ask(OWNER.email).expect(202);
    const unknown = await ask('ghost@studio.test').expect(202);
    expect(unknown.body).toEqual(known.body);
    t.mail.assertNotSent({ to: 'ghost@studio.test' });
    // The row exists, so the guess limit and the answer are the same as for a real account.
    expect(
      (await verify('ghost@studio.test', '123456').expect(401)).body.code,
    ).toBe('code_invalid');
  });

  it('mails nothing to a deactivated member or to one who has not accepted the invite', async () => {
    const owner = await bootstrapOwner(t);
    const member = await addMember(t, owner, {
      name: 'Noa Staff',
      email: 'noa@studio.test',
    });
    await t.prisma.staff.update({
      where: { id: member.staff.id },
      data: { active: false },
    });
    await t
      .http()
      .post('/v1/staff')
      .set(bearer(owner))
      .send({ name: 'Pending Pat', email: 'pat@studio.test', role: 'staff' })
      .expect(201);
    t.mail.clear();
    await ask('noa@studio.test').expect(202);
    await ask('pat@studio.test').expect(202);
    expect(t.mail.mails).toHaveLength(0);
  });

  it('refuses a second code within a minute and a sixth within an hour', async () => {
    await bootstrapOwner(t);
    await ask(OWNER.email).expect(202);
    const tooSoon = await ask(OWNER.email).expect(429);
    expect(tooSoon.body.code).toBe('code_rate_limited');
    expect(tooSoon.body.detail ?? tooSoon.body.message).toMatch(/שניות/);
    // The same limit applies to an address with no account.
    await ask('ghost@studio.test').expect(202);
    await ask('ghost@studio.test').expect(429);
  });

  it('stops after five codes in an hour and frees a slot as the oldest leaves the window', async () => {
    await bootstrapOwner(t);
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
    await t.prisma.loginCode.createMany({
      data: [50, 40, 30, 20, 10].map((m) => ({
        email: OWNER.email,
        purpose: 'login' as const,
        codeHash: 'x'.repeat(64),
        expiresAt: minutesAgo(m - 10),
        consumedAt: minutesAgo(m),
        createdAt: minutesAgo(m),
      })),
    });
    const blocked = await ask(OWNER.email).expect(429);
    expect(blocked.body.code).toBe('code_rate_limited');
    expect(JSON.stringify(blocked.body)).toContain('דקות');
    await t.prisma.loginCode.deleteMany({
      where: { createdAt: { lt: minutesAgo(45) } },
    });
    await ask(OWNER.email).expect(202);
  });

  it('validates the body with field-level errors', async () => {
    const res = await verify('nope', '12ab').expect(400);
    expect(res.body.code).toBe('validation_failed');
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(
      ['code', 'email'],
    );
  });

  it('gives a web client the refresh token as an httpOnly cookie, not in the body', async () => {
    await bootstrapOwner(t);
    t.mail.clear();
    await ask(OWNER.email).expect(202);
    const res = await t
      .http()
      .post('/v1/auth/code/verify')
      .set('X-Client', 'web')
      .send({ email: OWNER.email, code: mailedCode(t, OWNER.email) })
      .expect(200);
    const cookie = (
      (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []
    ).find((c) => c.startsWith('inkmind_rt='));
    expect(cookie).toContain('HttpOnly');
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body).not.toHaveProperty('refreshToken');
  });

  it('signs in through the shared helper too', async () => {
    await bootstrapOwner(t);
    const session = await signInWithCode(t, OWNER.email);
    expect(session.staff.email).toBe(OWNER.email);
  });
});
