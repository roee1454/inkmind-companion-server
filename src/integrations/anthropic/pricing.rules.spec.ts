import { describe, expect, it } from 'vitest';
import { estimateCostUsd } from './pricing.rules.js';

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
