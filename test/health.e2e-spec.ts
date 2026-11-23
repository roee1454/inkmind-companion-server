import { createTestApp, type TestApp } from './helpers/test-app.js';

describe('Health and error format (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('GET /v1/health is public and reports the database as up', async () => {
    const res = await t.http().get('/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('unknown routes answer with problem+json', async () => {
    const res = await t.http().get('/v1/nope').expect(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      status: 404,
      code: 'not_found',
      instance: '/v1/nope',
    });
  });
});
