import { generateText, wrapLanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelMeter } from '../src/integrations/anthropic/model-meter.client.js';
import { ModelUsageService } from '../src/domain/costs/model-usage/model-usage.service.js';
import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  sessionFor,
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
    await t.prisma.modelUsage.createMany({
      data: [
        { day: new Date(today), model: 'gemini-4-hydrogen', calls: 900, costMicroUsd: 10_000_000 },
        { day: new Date(today), model: 'claude-haiku-5-5', calls: 2000, costMicroUsd: 2_500_000 },
      ],
    });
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

  it('shows the month of every provider in shekels, with the bill of Meta fetched once and then kept', async () => {
    const res = await monthly().expect(200);
    expect(res.body).toMatchObject({ month, currency: 'ILS', settings: { botBudget: 0, whatsappBudget: 0, usdRate: 3.6, usdRateAuto: true, groqPaidPlan: false } });
    // No public source answers in the tests, so the saved rate is used.
    expect(res.body.exchangeRate).toEqual({ value: 3.6, source: 'manual', date: null });
    // 12.5 USD and 5 USD at 3.6.
    expect(provider(res.body, 'google')).toMatchObject({ status: 'ok', estimated: true, amount: 45, budget: null, budgetState: 'none' });
    expect(provider(res.body, 'google').lines.map((l) => l.key)).toEqual(['google', 'claude']);
    expect(provider(res.body, 'whatsapp')).toMatchObject({ status: 'ok', amount: 18 });
    expect(provider(res.body, 'whatsapp').allowances).toEqual([expect.objectContaining({ key: 'free_service', used: 40, limit: 1000 })]);
    // The tests run without a Groq key.
    expect(provider(res.body, 'groq')).toMatchObject({ status: 'not_configured', amount: 0 });
    expect(res.body.total.amount).toBe(63);
    // This month and the one before, once each.
    expect(t.costs.calls).toEqual({ whatsapp: 2 });

    await monthly().expect(200);
    expect(t.costs.calls).toEqual({ whatsapp: 2 });
  });

  it('says the bot is not connected without a Gemini key', async () => {
    await t.prisma.modelUsage.deleteMany();
    const res = await monthly().expect(200);
    expect(provider(res.body, 'google')).toMatchObject({ status: 'not_configured', amount: 0, lines: [] });
  });

  it('counts every call of the bot into its day, also calls that end together', async () => {
    const usage = t.app.get(ModelUsageService);
    const call = { model: 'gemini-4-hydrogen', inputTokens: 5000, cacheReadTokens: 4000, cacheWriteTokens: 0, outputTokens: 300, usd: 0.004 };
    await Promise.all(Array.from({ length: 10 }, () => usage.add(call, new Date('2026-12-02T23:59:59Z'))));
    await usage.add(call, new Date('2026-12-03T00:00:00Z'));
    const days = await t.prisma.modelUsage.findMany({ where: { day: { lt: new Date('2026-12-04'), gte: new Date('2026-12-01') } }, orderBy: { day: 'asc' } });
    expect(days.map((d) => [d.day.toISOString().slice(0, 10), d.calls, d.inputTokens, d.outputTokens, d.costMicroUsd])).toEqual([
      ['2026-12-02', 10, 50_000, 3_000, 40_000],
      ['2026-12-03', 1, 5_000, 300, 4_000],
    ]);
  });

  it("is told of the calls by the bot's own meter", async () => {
    await t.prisma.modelUsage.deleteMany();
    const model = wrapLanguageModel({
      model: new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text' as const, text: 'היי' }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } },
          warnings: [],
        }),
      }),
      middleware: t.app.get(ModelMeter, { strict: false }).middleware('gemini-4-hydrogen'),
    });
    await generateText({ model, prompt: 'x' });
    // The count is written beside the reply, never before it.
    await vi.waitFor(async () => {
      expect(await t.prisma.modelUsage.findMany()).toMatchObject([{ model: 'gemini-4-hydrogen', calls: 1, inputTokens: 1000, outputTokens: 100, costMicroUsd: 2250 }]);
    });
  });

  it('keeps the figures fetched before when a refresh fails, and says why', async () => {
    await monthly().expect(200);
    t.costs.whatsappError = new WhatsAppApiError('expired', 190, null, 401);
    const res = await t.http().post('/v1/costs/refresh').set(bearer(owner)).expect(200);
    expect(provider(res.body, 'whatsapp')).toMatchObject({ status: 'failed', amount: 18, error: { code: 'unauthorized' } });
    expect(provider(res.body, 'google').status).toBe('ok');
  });

  it('measures the month against the budgets set on the page', async () => {
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ botBudget: 40, whatsappBudget: 1000, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(200, { botBudget: 40, whatsappBudget: 1000, usdRate: 4, usdRateAuto: false, groqPaidPlan: false });
    const res = await monthly().expect(200);
    expect(provider(res.body, 'google')).toMatchObject({ amount: 50, budget: 40, budgetState: 'over' });
    expect(res.body.total.budget).toBe(1040);
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ botBudget: -1, whatsappBudget: 0, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(400);
  });

  it("converts at the Bank of Israel's rate of the day unless the studio set its own", async () => {
    t.costs.usdRate = { rate: 3.4, date: today, source: 'boi' };
    let res = await monthly().expect(200);
    expect(res.body.exchangeRate).toEqual({ value: 3.4, source: 'boi', date: today });
    // 12.5 USD at 3.4.
    expect(provider(res.body, 'google').amount).toBe(43);
    await t
      .http()
      .put('/v1/costs/settings')
      .set(bearer(owner))
      .send({ botBudget: 0, whatsappBudget: 0, usdRate: 4, usdRateAuto: false, groqPaidPlan: false })
      .expect(200);
    res = await monthly().expect(200);
    expect(res.body.exchangeRate).toEqual({ value: 4, source: 'manual', date: null });
    expect(provider(res.body, 'google').amount).toBe(50);
  });

  it('refuses a month that has not begun', async () => {
    const res = await monthly('?month=2999-01').expect(400);
    expect(res.body.code).toBe('cost_month_in_future');
    await monthly('?month=2026-13').expect(400);
  });

  it('is for owners and admins only', async () => {
    const row = await t.prisma.staff.create({ data: { email: 'artist@studio.test', role: 'staff', name: 'אמן' } });
    const artist = await sessionFor(t, row.id);
    await t.http().get('/v1/costs/monthly').set(bearer(artist)).expect(403);
    await t.http().get('/v1/costs/monthly').expect(401);
  });
});
