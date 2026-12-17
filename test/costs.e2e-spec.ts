import { AnthropicAdminError } from '../src/integrations/anthropic/cost-report.client.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  signInWithCode,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

interface Provider {
  provider: string;
  status: string;
  amount: number;
  budget: number | null;
  budgetState: string;
  error: { code: string } | null;
  lines: { key: string; amount: number | null }[];
  allowances: { key: string; used: number; limit: number }[];
  daily: { day: number; amount: number }[];
}

describe('Monthly costs (BC-074, e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    t.costs.claude = [
      { day: today, usd: 10, costType: 'tokens', tokenType: 'output_tokens', model: 'claude-sonnet-5-5' },
      { day: today, usd: 2.5, costType: 'tokens', tokenType: 'cache_read_input_tokens', model: 'claude-sonnet-5-5' },
    ];
    t.costs.whatsapp = {
      currency: 'USD',
      points: [
        { day: today, category: 'SERVICE', pricingType: 'FREE_CUSTOMER_SERVICE', volume: 40, cost: 0 },
        { day: today, category: 'UTILITY', pricingType: 'REGULAR', volume: 10, cost: 5 },
      ],
    };
  });
  afterAll(async () => {
    await t.close();
  });

  const monthly = (query = '') => t.http().get(`/v1/costs/monthly${query}`).set(bearer(owner));
  const provider = (body: { providers: Provider[] }, key: string) => body.providers.find((p) => p.provider === key)!;

  it('shows the month of every provider in shekels, fetched once and then kept', async () => {
    const res = await monthly().expect(200);
    expect(res.body).toMatchObject({ month, currency: 'ILS', settings: { claudeBudget: 0, whatsappBudget: 0, usdRate: 3.6, usdRateAuto: true, groqPaidPlan: false } });
    // No public source answers in the tests, so the saved rate is used.
    expect(res.body.exchangeRate).toEqual({ value: 3.6, source: 'manual', date: null });
    // 12.5 USD and 5 USD at 3.6.
    expect(provider(res.body, 'claude')).toMatchObject({ status: 'ok', amount: 45, budget: null, budgetState: 'none' });
    expect(provider(res.body, 'claude').lines.map((l) => l.key)).toEqual(['output', 'cache_read']);
    expect(provider(res.body, 'whatsapp')).toMatchObject({ status: 'ok', amount: 18 });
    expect(provider(res.body, 'whatsapp').allowances).toEqual([expect.objectContaining({ key: 'free_service', used: 40, limit: 1000 })]);
    // The tests run without a Groq key.
    expect(provider(res.body, 'groq')).toMatchObject({ status: 'not_configured', amount: 0 });
    expect(res.body.total.amount).toBe(63);
    // This month and the one before, once each.
    expect(t.costs.calls).toEqual({ claude: 2, whatsapp: 2 });

    await monthly().expect(200);
    expect(t.costs.calls).toEqual({ claude: 2, whatsapp: 2 });
  });

  it('says Claude is not connected without an Admin key', async () => {
    t.costs.claudeConfigured = false;
    const res = await monthly().expect(200);
    expect(provider(res.body, 'claude')).toMatchObject({ status: 'not_configured', amount: 0 });
    expect(t.costs.calls.claude).toBe(0);
  });

  it('keeps the figures fetched before when a refresh fails, and says why', async () => {
    await monthly().expect(200);
    t.costs.claudeError = new AnthropicAdminError('invalid x-api-key', 401);
    const res = await t.http().post('/v1/costs/refresh').set(bearer(owner)).expect(200);
    expect(provider(res.body, 'claude')).toMatchObject({ status: 'failed', amount: 45, error: { code: 'unauthorized' } });
    expect(provider(res.body, 'whatsapp').status).toBe('ok');
  });

  it('measures the month against the budgets set on the page', async () => {
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ claudeBudget: 40, whatsappBudget: 1000, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(200, { claudeBudget: 40, whatsappBudget: 1000, usdRate: 4, usdRateAuto: false, groqPaidPlan: false });
    const res = await monthly().expect(200);
    expect(provider(res.body, 'claude')).toMatchObject({ amount: 50, budget: 40, budgetState: 'over' });
    expect(res.body.total.budget).toBe(1040);
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ claudeBudget: -1, whatsappBudget: 0, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(400);
  });

  it("converts at the Bank of Israel's rate of the day unless the studio set its own", async () => {
    t.costs.usdRate = { rate: 3.4, date: today, source: 'boi' };
    let res = await monthly().expect(200);
    expect(res.body.exchangeRate).toEqual({ value: 3.4, source: 'boi', date: today });
    // 12.5 USD at 3.4.
    expect(provider(res.body, 'claude').amount).toBe(43);
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ claudeBudget: 0, whatsappBudget: 0, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(200);
    res = await monthly().expect(200);
    expect(res.body.exchangeRate).toEqual({ value: 4, source: 'manual', date: null });
    expect(provider(res.body, 'claude').amount).toBe(50);
  });

  it('refuses a month that has not begun', async () => {
    const res = await monthly('?month=2999-01').expect(400);
    expect(res.body.code).toBe('cost_month_in_future');
    await monthly('?month=2026-13').expect(400);
  });

  it('is for owners and admins only', async () => {
    await t.prisma.staff.create({ data: { email: 'artist@studio.test', role: 'staff', name: 'אמן' } });
    const artist = await signInWithCode(t, 'artist@studio.test');
    await t.http().get('/v1/costs/monthly').set(bearer(artist)).expect(403);
    await t.http().get('/v1/costs/monthly').expect(401);
  });
});
