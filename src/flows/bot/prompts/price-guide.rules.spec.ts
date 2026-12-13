import { describe, expect, it } from 'vitest';
import { PRICE_GUIDE, buildPriceGuideBlock } from './price-guide.rules.js';

describe('price guide', () => {
  it('has ranges that grow with the size and do not overlap', () => {
    for (const [i, row] of PRICE_GUIDE.entries()) {
      expect(row.max).toBeGreaterThan(row.min);
      const next = PRICE_GUIDE[i + 1];
      if (next) expect(next.min).toBeGreaterThanOrEqual(row.max);
    }
  });

  it('says every range and keeps cover-ups and big pieces for staff', () => {
    const block = buildPriceGuideBlock();
    expect(block).toContain('₪400 עד ₪700');
    expect(block).toContain('₪1,400 עד ₪2,800');
    expect(block).toContain('cover-up');
    expect(block).toContain('consultation_alert');
  });
});
