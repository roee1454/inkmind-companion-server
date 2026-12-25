import { describe, expect, it } from 'vitest';
import { INTERPRETER_AI_MODEL, PHRASER_AI_MODEL, TRANSLATOR_AI_MODEL } from './defaults.js';
import { costForBudgetUsd, estimateCostUsd, mostUsd } from './pricing.rules.js';

describe('estimateCostUsd', () => {
  it('prices fresh, cached and written input apart, and the output', () => {
    const cost = estimateCostUsd('claude-sonnet-5-5', {
      inputTokens: 1_000_000,
      cacheReadTokens: 400_000,
      cacheWriteTokens: 100_000,
      outputTokens: 100_000,
    });
    // 500k fresh * 2 + 400k * 0.1 + 100k * 4 + 100k * 10, per million
    expect(cost).toBeCloseTo(1 + 0.04 + 0.4 + 1, 6);
  });

  it('knows the price of every model the bot uses', () => {
    for (const model of [INTERPRETER_AI_MODEL, PHRASER_AI_MODEL, TRANSLATOR_AI_MODEL])
      expect(estimateCostUsd(model, { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }), model).not.toBeNull();
  });

  it('does not guess for an unknown model', () => {
    expect(
      estimateCostUsd('x', {
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBeNull();
  });
});

describe('costForBudgetUsd', () => {
  it('prices an unlisted model at the Opus level instead of free', () => {
    const u = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
    expect(costForBudgetUsd('claude-something-new', u)).toBeCloseTo(30, 6);
    expect(costForBudgetUsd('claude-haiku-5-5', u)).toBeCloseTo(0.6, 6);
  });
});

describe('mostUsd', () => {
  it('is more than any call with that prompt can cost', () => {
    const prompt = 'שלום, אפשר לקבוע תור לקעקוע?'.repeat(200);
    const bytes = Buffer.byteLength(prompt);
    const dearest = costForBudgetUsd('claude-haiku-5-5', { inputTokens: prompt.length, cacheReadTokens: 0, cacheWriteTokens: prompt.length, outputTokens: 4_000 });
    expect(mostUsd('claude-haiku-5-5', bytes)).toBeGreaterThan(dearest);
    expect(mostUsd('claude-haiku-5-5', bytes)).toBeLessThan(0.02);
  });
});
