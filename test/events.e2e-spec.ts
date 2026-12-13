import type { AddressInfo } from 'node:net';
import { EventsService } from '../src/platform/events/events.service.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Live event stream (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let base: string;

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0);
    base = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  /** Opens the stream, runs `act`, and returns the text received until `until` shows up. */
  async function listen(
    until: string,
    act: () => void | Promise<void>,
  ): Promise<{ status: number; type: string | null; text: string }> {
    const controller = new AbortController();
    const res = await fetch(`${base}/v1/events`, {
      headers: bearer(owner),
      signal: controller.signal,
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const timeout = setTimeout(() => controller.abort(), 4000);
    await act();
    try {
      while (!text.includes(until)) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
      }
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
    return { status: res.status, type: res.headers.get('content-type'), text };
  }

  it('streams a change as a named event carrying ids only', async () => {
    const { status, type, text } = await listen('customer.updated', () =>
      t.app
        .get(EventsService)
        .emit({ type: 'customer.updated', customerId: 'c1' }),
    );
    expect(status).toBe(200);
    expect(type).toContain('text/event-stream');
    expect(text).toContain('event: customer.updated');
    expect(text).toContain('"customerId":"c1"');
  });

  it('delivers the events real changes produce', async () => {
    const { text } = await listen('customer.updated', async () => {
      await t
        .http()
        .post('/v1/customers')
        .set(bearer(owner))
        .send({ phone: '0501234567' })
        .expect(201);
    });
    expect(text).toContain('event: customer.updated');
  });

  it('announces any database write as data.changed with the table, cascades included', async () => {
    const { text } = await listen('"table":"customers"', async () => {
      await t
        .http()
        .post('/v1/customers')
        .set(bearer(owner))
        .send({ phone: '0507654321' })
        .expect(201);
    });
    expect(text).toContain('event: data.changed');
    expect(text).toContain('"table":"customers"');
  });

  it('refuses a caller without a valid token', async () => {
    expect((await fetch(`${base}/v1/events`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/v1/events`, {
          headers: { Authorization: 'Bearer nope' },
        })
      ).status,
    ).toBe(401);
  });
});
