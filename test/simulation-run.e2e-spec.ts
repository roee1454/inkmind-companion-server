import { generateText } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SimulationRuns } from '../src/domain/costs/simulation-runs/simulation-runs.service.js';
import { CustomerTeller } from '../src/flows/booking-engine/reply/teller.service.js';
import { mostUsd } from '../src/integrations/anthropic/pricing.rules.js';
import { customer, engineStudio } from './helpers/acceptance.js';
import { createTestApp, resetDatabase, type TestApp } from './helpers/test-app.js';

const TOKEN = { 'x-simulation-token': 'x'.repeat(40) };

/** BC-091: a round of live tests has a hard budget and a stop, and neither touches a real customer. */
describe('Simulation runs (e2e)', () => {
  let t: TestApp;
  let runs: SimulationRuns;

  beforeAll(async () => {
    process.env.SIMULATION_TOKEN = TOKEN['x-simulation-token'];
    t = await createTestApp();
    runs = t.app.get(SimulationRuns, { strict: false });
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    t.bookingTimers.reset();
    await engineStudio(t);
  });
  afterAll(async () => {
    delete process.env.SIMULATION_TOKEN;
    await t.close();
  });

  const post = (path: string, body: object = {}) => t.http().post(`/v1/simulation/${path}`).set(TOKEN).send(body);
  const simulated = async () => {
    const c = await customer(t, 'סימולציה');
    await t.prisma.customer.update({ where: { id: c.customer.id }, data: { phone: '+999123456' } });
    return c;
  };
  const calls = () => t.models.interpreterPrompts.length + t.models.phraserPrompts.length;
  const sent = () => t.whatsapp.sentText.length;
  const books = { intent: 'book', kind: 'session', artist: 'רואי' } as const;

  it('with no run the bot does not answer a simulated customer, and whoever tests is told; a real one is answered', async () => {
    const before = sent();
    const c = await simulated();
    expect((await c.says('רוצה קעקוע אצל רואי', books)).outcome).toEqual({ ran: false, reason: 'simulation_over' });
    expect(calls()).toBe(0);
    expect(sent()).toBe(before);
    expect((await post('messages', { phone: '+999123456', text: 'היי' }).expect(409)).body.code).toBe('simulation_run_required');
    expect((await post('staff/health-form', { phone: '+999123456' }).expect(409)).body.code).toBe('simulation_run_required');

    const real = await customer(t, 'דנה');
    expect((await real.says('רוצה קעקוע אצל רואי', books)).outcome).toMatchObject({ ran: true });
    expect(await runs.latest()).toBeNull();
  });

  it('counts what the calls of a simulated customer cost, and nothing of a real one', async () => {
    await post('run', { budgetUsd: 1 }).expect(201);
    const c = await simulated();
    expect((await c.says('רוצה קעקוע אצל רואי', books)).outcome).toMatchObject({ ran: true });
    const { run } = (await t.http().get('/v1/simulation/run').set(TOKEN).expect(200)).body;
    expect(run).toMatchObject({ state: 'open', budgetUsd: 1 });
    // Settled at what the calls cost, not at what was set aside for them.
    expect(run.spentUsd).toBeGreaterThan(0);
    expect(run.spentUsd).toBeLessThan(0.0001);
    const real = await customer(t, 'דנה');
    await real.says('רוצה קעקוע אצל רואי', books);
    expect((await runs.latest())!.spentUsd).toBe(run.spentUsd);
  });

  it('ends by itself when the budget is used up: no more calls and no more messages', async () => {
    await runs.start(1, null);
    // Each call costs half a dollar: the interpreter's and the phraser's use the budget up.
    t.models.outputTokens = 1_000_000;
    const c = await simulated();
    await c.says('רוצה קעקוע אצל רואי', books);
    const [made, before] = [calls(), sent()];
    await c.says('פרח על היד', { intent: 'give_details', description: 'פרח' });
    expect(calls()).toBe(made);
    expect(sent()).toBe(before);
    expect(await runs.latest()).toMatchObject({ state: 'spent' });
    expect((await post('messages', { phone: '+999123456', text: 'היי' }).expect(409)).body.code).toBe('simulation_run_required');
  });

  it('a stop in the middle of a turn holds: the answer being written is not sent, and staff actions and timers stay silent', async () => {
    await runs.start(5, null);
    const c = await simulated();
    await c.says('רוצה קעקוע אצל רואי', books);
    const before = sent();
    t.models.duringPhrase = async () => {
      expect((await post('run/stop').expect(200)).body.run.state).toBe('stopped');
    };
    expect((await c.says('פרח על היד', { intent: 'give_details', description: 'פרח' })).outcome).toEqual({ ran: false, reason: 'simulation_over' });
    t.models.duringPhrase = null;
    expect(sent()).toBe(before);
    expect(await t.prisma.botTurn.count({ where: { outcome: null } })).toBe(0);

    const made = calls();
    const request = (await c.request())!;
    const step = { entity: 'booking_requests', id: request.id, from: request.state, to: request.state, event: 'x', effects: [] } as never;
    for (const by of ['staff', 'timer'] as const) await t.app.get(CustomerTeller, { strict: false }).tell([step], by, c.customer.id);
    expect(calls()).toBe(made);
    expect(sent()).toBe(before);
  });

  it('calls made at the same moment cannot pass the budget together', async () => {
    const prompt = 'שלום';
    let running = 0;
    t.models.duringPhrase = async () => {
      running++;
      await new Promise((r) => setTimeout(r, 300));
    };
    // Each sets aside at least the price of the most it can write.
    const most = mostUsd('claude-haiku-5-5', 0);
    const budget = 0.02;
    await runs.start(budget, null);
    const results = await Promise.all(
      Array.from({ length: 30 }, () => runs.pay('+999123456', () => generateText({ model: t.models.phraser(), prompt, maxRetries: 0 }).catch(() => null))),
    );
    expect(running).toBeGreaterThan(0);
    expect(running).toBeLessThanOrEqual(Math.floor(budget / most));
    expect(results.filter((r) => !r.over).length).toBeLessThanOrEqual(running);
    expect((await runs.latest())!.spentUsd).toBeLessThanOrEqual(budget);
  });

  it('allows one open run, and none above $5', async () => {
    expect((await post('run', { budgetUsd: 5.01 }).expect(400)).body.code).toBe('validation_failed');
    expect((await post('run').expect(201)).body).toMatchObject({ state: 'open', budgetUsd: 5, spentUsd: 0 });
    expect((await post('run').expect(409)).body.code).toBe('simulation_run_open');
    await post('run/stop').expect(200);
    await post('run', { budgetUsd: 2 }).expect(201);
  });
});
