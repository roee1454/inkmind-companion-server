import { SoftwareAuthenticator } from './helpers/software-authenticator.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';

const RP_ID = 'app.studio.test';
const ORIGIN = 'https://app.studio.test';

describe('Passkeys (e2e)', () => {
  let t: TestApp;
  const saved = {
    id: process.env.WEBAUTHN_RP_ID,
    origins: process.env.WEBAUTHN_ORIGINS,
  };

  beforeAll(async () => {
    process.env.WEBAUTHN_RP_ID = RP_ID;
    process.env.WEBAUTHN_ORIGINS = ORIGIN;
    t = await createTestApp();
  });
  beforeEach(() => resetDatabase(t));
  afterAll(async () => {
    await t.close();
    if (saved.id === undefined) delete process.env.WEBAUTHN_RP_ID;
    else process.env.WEBAUTHN_RP_ID = saved.id;
    if (saved.origins === undefined) delete process.env.WEBAUTHN_ORIGINS;
    else process.env.WEBAUTHN_ORIGINS = saved.origins;
  });

  async function register(device: SoftwareAuthenticator, accessToken: string) {
    const opts = await t
      .http()
      .post('/v1/auth/passkeys/register/options')
      .set(bearer({ accessToken }))
      .expect(200);
    return t
      .http()
      .post('/v1/auth/passkeys/register/verify')
      .set(bearer({ accessToken }))
      .send({
        response: device.create(opts.body.options),
        deviceName: 'iPhone של דנה',
      });
  }

  const loginOptions = () =>
    t.http().post('/v1/auth/passkeys/login/options').expect(200);

  it('registers a passkey, lists it, and signs in with it', async () => {
    const owner = await bootstrapOwner(t);
    const device = new SoftwareAuthenticator(RP_ID, ORIGIN);
    const created = await register(device, owner.accessToken).then((r) =>
      r.status === 201 ? r : Promise.reject(new Error(JSON.stringify(r.body))),
    );
    expect(created.body).toMatchObject({
      deviceName: 'iPhone של דנה',
      lastUsedAt: null,
    });

    const list = await t
      .http()
      .get('/v1/auth/passkeys')
      .set(bearer(owner))
      .expect(200);
    expect(list.body.items).toHaveLength(1);

    const { challengeId, options } = (await loginOptions()).body;
    const session = await t
      .http()
      .post('/v1/auth/passkeys/login/verify')
      .send({ challengeId, response: device.get(options) })
      .expect(200);
    expect(session.body.accessToken).toEqual(expect.any(String));
    expect(session.body.staff.email).toBe(owner.staff.email);
    await t.http().get('/v1/auth/me').set(bearer(session.body)).expect(200);
  });

  it('asks for a key on this device, and names the device key at sign-in', async () => {
    const owner = await bootstrapOwner(t);
    const opts = await t
      .http()
      .post('/v1/auth/passkeys/register/options')
      .set(bearer(owner))
      .expect(200);
    expect(opts.body.options.authenticatorSelection).toMatchObject({
      authenticatorAttachment: 'platform',
      userVerification: 'required',
    });
    const device = new SoftwareAuthenticator(RP_ID, ORIGIN);
    const response = device.create(opts.body.options);
    await t
      .http()
      .post('/v1/auth/passkeys/register/verify')
      .set(bearer(owner))
      .send({ response, deviceName: 'iPhone' })
      .expect(201);

    const named = await t
      .http()
      .post('/v1/auth/passkeys/login/options')
      .send({ credentialId: response.id })
      .expect(200);
    expect(named.body.options.allowCredentials).toEqual([
      expect.objectContaining({ id: response.id }),
    ]);
    const unknown = await t
      .http()
      .post('/v1/auth/passkeys/login/options')
      .send({ credentialId: 'not-a-credential' })
      .expect(200);
    expect(unknown.body.options.allowCredentials ?? []).toHaveLength(0);
  });

  it('spends a challenge once', async () => {
    const owner = await bootstrapOwner(t);
    const device = new SoftwareAuthenticator(RP_ID, ORIGIN);
    await register(device, owner.accessToken);
    const { challengeId, options } = (await loginOptions()).body;
    const response = device.get(options);
    await t
      .http()
      .post('/v1/auth/passkeys/login/verify')
      .send({ challengeId, response })
      .expect(200);
    await t
      .http()
      .post('/v1/auth/passkeys/login/verify')
      .send({ challengeId, response })
      .expect(401);
  });

  it('refuses a response signed for another origin', async () => {
    const owner = await bootstrapOwner(t);
    const device = new SoftwareAuthenticator(RP_ID, ORIGIN);
    await register(device, owner.accessToken);
    const { challengeId, options } = (await loginOptions()).body;
    const phisher = new SoftwareAuthenticator(RP_ID, 'https://evil.test');
    Object.assign(phisher, { credentialId: device.credentialId });
    const res = await t
      .http()
      .post('/v1/auth/passkeys/login/verify')
      .send({ challengeId, response: phisher.get(options) });
    expect(res.status).toBe(401);
  });

  it('does not sign in with a revoked passkey', async () => {
    const owner = await bootstrapOwner(t);
    const device = new SoftwareAuthenticator(RP_ID, ORIGIN);
    const created = await register(device, owner.accessToken);
    await t
      .http()
      .delete(`/v1/auth/passkeys/${created.body.id}`)
      .set(bearer(owner))
      .expect(204);
    const { challengeId, options } = (await loginOptions()).body;
    await t
      .http()
      .post('/v1/auth/passkeys/login/verify')
      .send({ challengeId, response: device.get(options) })
      .expect(401);
    await t
      .http()
      .delete(`/v1/auth/passkeys/${created.body.id}`)
      .set(bearer(owner))
      .expect(404);
  });

  it('needs a signed-in member to register', async () => {
    await t.http().post('/v1/auth/passkeys/register/options').expect(401);
  });
});
