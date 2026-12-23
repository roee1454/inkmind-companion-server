import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { RelayService } from '../src/flows/live-sync/relay.service.js';
import { ChangeLogService } from '../src/platform/live/change-log.service.js';
import {
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

interface Frame {
  type: string;
  cursor?: string;
  changes?: {
    entity: string;
    id: string;
    op: string;
    data?: Record<string, unknown>;
    conversationId?: string;
  }[];
}

/** A test client: collects frames, and waits for the next one of a type. */
class StreamClient {
  readonly frames: Frame[] = [];
  closed: { code: number; reason: string } | null = null;
  private readonly socket: WebSocket;
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.on('message', (raw: Buffer) => {
      this.frames.push(JSON.parse(raw.toString()) as Frame);
      this.notify();
    });
    this.socket.on('close', (code: number, reason: Buffer) => {
      this.closed = { code, reason: reason.toString() };
      this.notify();
    });
  }

  opened(): Promise<void> {
    return new Promise((resolve) => this.socket.once('open', () => resolve()));
  }

  send(frame: unknown): void {
    this.socket.send(JSON.stringify(frame));
  }

  async next(type: string, from = 0): Promise<Frame> {
    const deadline = Date.now() + 4000;
    for (;;) {
      const found = this.frames.slice(from).find((f) => f.type === type);
      if (found) return found;
      if (this.closed || Date.now() > deadline)
        throw new Error(
          `no ${type} frame (closed: ${JSON.stringify(this.closed)})`,
        );
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 100);
      });
    }
  }

  /** The changes frame that carries this record; frames about anything else may come before it. */
  async nextAbout(entity: string, id: string, from = 0): Promise<Frame> {
    for (let at = from; ; ) {
      const frame = await this.next('changes', at);
      if (frame.changes!.some((x) => x.entity === entity && x.id === id))
        return frame;
      at = this.frames.indexOf(frame) + 1;
    }
  }

  async whenClosed(): Promise<{ code: number; reason: string }> {
    const deadline = Date.now() + 4000;
    while (!this.closed && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 20));
    return this.closed!;
  }

  close(): void {
    this.socket.close();
  }

  private notify(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const r of w) r();
  }
}

describe('Live stream over WebSocket (e2e, BC-067)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let url: string;
  const open: StreamClient[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0);
    url = `ws://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/v1/stream`;
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    // The relay's head moves past the setup's own writes before each test.
    await t.app.get(RelayService).flush();
  });
  afterEach(() => {
    for (const c of open.splice(0)) c.close();
  });
  afterAll(() => t.close());

  async function connect(cursor?: string): Promise<StreamClient> {
    const c = new StreamClient(url);
    open.push(c);
    await c.opened();
    c.send({
      type: 'hello',
      token: owner.accessToken,
      ...(cursor ? { cursor } : {}),
    });
    return c;
  }

  const flush = () => t.app.get(RelayService).flush();

  it('a client without a cursor is told to load everything, then goes live', async () => {
    const c = await connect();
    const reset = await c.next('reset');
    const live = await c.next('live');
    expect(reset.cursor).toMatch(/^\d+:\d+$/);
    expect(live.cursor).toBe(reset.cursor);
  });

  it('sends a new message whole, with its conversation, and the inbox row after it', async () => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id);
    // The setup's own writes go out first, so a background relay tick cannot send them as the frame read below.
    await flush();
    const c = await connect();
    await c.next('live');
    const from = c.frames.length;
    const message = await makeMessage(t, conversation.id, {
      body: 'אפשר לקבוע?',
    });
    await flush();
    const frame = await c.next('changes', from);
    const kinds = frame.changes!.map((x) => `${x.entity}:${x.op}`);
    expect(kinds.indexOf('message:upsert')).toBeLessThan(
      kinds.indexOf('conversation:upsert'),
    );
    const sent = frame.changes!.find((x) => x.entity === 'message')!;
    expect(sent).toMatchObject({
      id: message.id,
      conversationId: conversation.id,
    });
    expect(sent.data).toMatchObject({
      id: message.id,
      body: 'אפשר לקבוע?',
      direction: 'inbound',
    });
    const row = frame.changes!.find((x) => x.entity === 'conversation')!;
    expect(row.data).toMatchObject({
      id: conversation.id,
      customerName: 'דנה',
      unreadCount: 1,
    });
  });

  it("BC-102: a customer put on the blacklist sends their inbox row too, so the mark shows without a reload", async () => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id);
    await flush();
    const c = await connect();
    await c.next('live');
    const from = c.frames.length;
    const res = await t
      .http()
      .put(`/v1/customers/${customer.id}/blacklist`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'no_show' });
    expect(res.status).toBe(200);
    await flush();
    const frame = await c.nextAbout('customer', customer.id, from);
    expect(frame.changes).toContainEqual({
      entity: 'customer',
      id: customer.id,
      op: 'upsert',
    });
    const row = frame.changes!.find((x) => x.entity === 'conversation')!;
    expect(row.data).toMatchObject({
      id: conversation.id,
      customerBlacklisted: true,
    });
  });

  it('sends a change made through the API as soon as it commits, and nothing for a write that rolled back', async () => {
    const c = await connect();
    await c.next('live');
    const from = c.frames.length;
    await t.prisma
      .$transaction(async (tx) => {
        await tx.customer.create({ data: { phone: '+972501112233' } });
        throw new Error('rolled back');
      })
      .catch(() => undefined);
    const res = await t
      .http()
      .post('/v1/customers')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'נועה', phone: '0502223344' });
    expect(res.status).toBe(201);
    await flush();
    const frame = await c.next('changes', from);
    const customers = frame.changes!.filter((x) => x.entity === 'customer');
    expect(customers).toEqual([
      { entity: 'customer', id: res.body.id, op: 'upsert' },
    ]);
  });

  it('wakes on the database notification, with nobody asking it to read', async () => {
    const c = await connect();
    await c.next('live');
    const from = c.frames.length;
    const customer = await makeCustomer(t);
    const frame = await c.next('changes', from);
    expect(frame.changes).toContainEqual({
      entity: 'customer',
      id: customer.id,
      op: 'upsert',
    });
  });

  it('a client that reconnects with its cursor gets only what it missed, each entity once', async () => {
    const first = await connect();
    const { cursor } = await first.next('live');
    first.close();
    const customer = await makeCustomer(t);
    await t.prisma.customer.update({
      where: { id: customer.id },
      data: { name: 'א' },
    });
    await t.prisma.customer.update({
      where: { id: customer.id },
      data: { name: 'ב' },
    });
    await flush();
    const again = await connect(cursor);
    const frame = await again.next('changes');
    expect(frame.changes).toEqual([
      { entity: 'customer', id: customer.id, op: 'upsert' },
    ]);
    await again.next('live');
    expect(again.frames.some((f) => f.type === 'reset')).toBe(false);
  });

  it('a cursor the log cannot serve (another database, or pruned) means load everything', async () => {
    const c = await connect('1:999999');
    await c.next('reset');
    await c.next('live');
  });

  it('after the log is pruned past a cursor, that client loads everything', async () => {
    const first = await connect();
    const { cursor } = await first.next('live');
    first.close();
    await makeCustomer(t);
    await makeCustomer(t);
    await flush();
    await t.app.get(ChangeLogService).prune(new Date(Date.now() + 60_000));
    await makeCustomer(t);
    await flush();
    const again = await connect(cursor);
    await again.next('reset');
    await again.next('live');
  });

  it('a deleted entity is sent as a delete', async () => {
    const customer = await makeCustomer(t);
    const c = await connect();
    await c.next('live');
    const from = c.frames.length;
    await t.prisma.customer.delete({ where: { id: customer.id } });
    await flush();
    const frame = await c.next('changes', from);
    expect(frame.changes).toContainEqual({
      entity: 'customer',
      id: customer.id,
      op: 'delete',
    });
  });

  it('closes a connection without a valid token', async () => {
    const c = new StreamClient(url);
    open.push(c);
    await c.opened();
    c.send({ type: 'hello', token: 'not-a-token' });
    expect((await c.whenClosed()).code).toBe(4401);
  });

  it('closes a connection that sends something unreadable', async () => {
    const c = new StreamClient(url);
    open.push(c);
    await c.opened();
    c.send({ type: 'subscribe' });
    expect((await c.whenClosed()).code).toBe(4400);
  });
});
