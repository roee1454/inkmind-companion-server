import { generateKeyPairSync, createVerify } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Env } from '../../platform/config/env.schema.js';
import { FcmClient, FcmTokenGone } from './fcm.client.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const ACCOUNT = JSON.stringify({
  client_email: 'push@inkmind-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const client = (env: Partial<Env>) =>
  new FcmClient({
    get: (key: keyof Env) => env[key],
  } as unknown as ConfigService<Env, true>);
const CONFIGURED = {
  FCM_PROJECT_ID: 'inkmind-test',
  FCM_SERVICE_ACCOUNT_JSON: ACCOUNT,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

/** A token exchange that succeeds, then answers every send with `reply`. */
const answers = (reply: () => Response) =>
  fetchMock.mockImplementation(async (url: string) =>
    url.includes('oauth2.googleapis.com')
      ? json({ access_token: 'access-1', expires_in: 3600 })
      : reply(),
  );

describe('FcmClient', () => {
  it('is configured only with a project id and a readable service account', () => {
    expect(client(CONFIGURED).isConfigured()).toBe(true);
    expect(client({ FCM_PROJECT_ID: 'p' }).isConfigured()).toBe(false);
    expect(client({ FCM_SERVICE_ACCOUNT_JSON: ACCOUNT }).isConfigured()).toBe(
      false,
    );
    expect(
      client({
        ...CONFIGURED,
        FCM_SERVICE_ACCOUNT_JSON: '{"nope":1}',
      }).isConfigured(),
    ).toBe(false);
    expect(
      client({
        ...CONFIGURED,
        FCM_SERVICE_ACCOUNT_JSON: 'not json',
      }).isConfigured(),
    ).toBe(false);
  });

  it('signs the token request with the service account key and sends the message', async () => {
    answers(() => json({ name: 'projects/inkmind-test/messages/1' }));
    await client(CONFIGURED).send('device-token', {
      title: 'הודעה חדשה',
      body: 'שלום',
      url: '/conversations/c1',
      tag: 'conv-c1',
    });

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]!;
    expect(tokenUrl).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(tokenInit.body as URLSearchParams);
    expect(form.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    );
    const [header, claims, signature] = form.get('assertion')!.split('.');
    expect(JSON.parse(Buffer.from(header!, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });
    expect(
      JSON.parse(Buffer.from(claims!, 'base64url').toString()),
    ).toMatchObject({
      iss: 'push@inkmind-test.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
    });
    expect(
      createVerify('RSA-SHA256')
        .update(`${header}.${claims}`)
        .verify(publicKey, Buffer.from(signature!, 'base64url')),
    ).toBe(true);

    const [sendUrl, sendInit] = fetchMock.mock.calls[1]!;
    expect(sendUrl).toBe(
      'https://fcm.googleapis.com/v1/projects/inkmind-test/messages:send',
    );
    expect(sendInit.headers.authorization).toBe('Bearer access-1');
    expect(JSON.parse(sendInit.body)).toEqual({
      message: {
        token: 'device-token',
        notification: { title: 'הודעה חדשה', body: 'שלום' },
        data: { url: '/conversations/c1', tag: 'conv-c1' },
        android: { priority: 'HIGH', notification: { tag: 'conv-c1' } },
        apns: {
          headers: { 'apns-priority': '10' },
          payload: { aps: { sound: 'default' } },
        },
      },
    });
  });

  it('exchanges the key once and reuses the access token', async () => {
    answers(() => json({}));
    const fcm = client(CONFIGURED);
    await Promise.all([
      fcm.send('a', { title: 't', body: 'b' }),
      fcm.send('b', { title: 't', body: 'b' }),
    ]);
    await fcm.send('c', { title: 't', body: 'b' });
    const exchanges = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('oauth2.googleapis.com'),
    );
    expect(exchanges).toHaveLength(1);
  });

  it.each([
    [
      404,
      {
        error: {
          status: 'NOT_FOUND',
          details: [{ errorCode: 'UNREGISTERED' }],
        },
      },
    ],
    [
      400,
      {
        error: {
          status: 'INVALID_ARGUMENT',
          message:
            'The registration token is not a valid FCM registration token',
        },
      },
    ],
  ])(
    'reports a token Firebase rejects with %i as gone',
    async (status, body) => {
      answers(() => json(body, status));
      await expect(
        client(CONFIGURED).send('old', { title: 't', body: 'b' }),
      ).rejects.toBeInstanceOf(FcmTokenGone);
    },
  );

  it('lets other failures through, and forgets the access token after a 401', async () => {
    answers(() => json({ error: { message: 'bad credentials' } }, 401));
    const fcm = client(CONFIGURED);
    await expect(fcm.send('t', { title: 't', body: 'b' })).rejects.toThrow(
      /FCM answered 401/,
    );
    await expect(fcm.send('t', { title: 't', body: 'b' })).rejects.toThrow();
    const exchanges = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('oauth2.googleapis.com'),
    );
    expect(exchanges).toHaveLength(2);
  });
});
