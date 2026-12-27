import { createTestApp, type TestApp } from './helpers/test-app.js';

const KEYS = [
  'APPLE_TEAM_ID',
  'IOS_BUNDLE_ID',
  'ANDROID_PACKAGE',
  'ANDROID_CERT_SHA256',
] as const;

describe('Universal and app link files (e2e)', () => {
  let t: TestApp | undefined;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

  afterEach(async () => {
    await t?.close();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('answers 404 until the variables are set', async () => {
    for (const k of KEYS) delete process.env[k];
    t = await createTestApp();
    await t.http().get('/.well-known/apple-app-site-association').expect(404);
    await t.http().get('/.well-known/assetlinks.json').expect(404);
  });

  it('serves both files at the host root, without authentication and outside /v1', async () => {
    Object.assign(process.env, {
      APPLE_TEAM_ID: 'ABCDE12345',
      IOS_BUNDLE_ID: 'com.inkmind.app',
      ANDROID_PACKAGE: 'com.inkmind.app',
      ANDROID_CERT_SHA256: 'AA:BB, CC:DD',
    });
    t = await createTestApp();
    const apple = await t
      .http()
      .get('/.well-known/apple-app-site-association')
      .expect(200);
    expect(apple.headers['content-type']).toMatch(/application\/json/);
    expect(apple.body.applinks.details[0].appIDs).toEqual([
      'ABCDE12345.com.inkmind.app',
    ]);
    expect(apple.body.applinks.details[0].components).toContainEqual({
      '/': '/invite',
    });
    expect(apple.body.applinks.details[0].components).toContainEqual({
      '/': '/projects/*',
    });
    expect(apple.body.webcredentials).toEqual({
      apps: ['ABCDE12345.com.inkmind.app'],
    });
    const android = await t
      .http()
      .get('/.well-known/assetlinks.json')
      .expect(200);
    expect(android.body[0].relation).toContain(
      'delegate_permission/common.get_login_creds',
    );
    expect(android.body[0].target).toEqual({
      namespace: 'android_app',
      package_name: 'com.inkmind.app',
      sha256_cert_fingerprints: ['AA:BB', 'CC:DD'],
    });
  });
});
