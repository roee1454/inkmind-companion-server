import { describe, expect, it } from 'vitest';
import { buildFaqBlock } from './faq.rules.js';

describe('buildFaqBlock', () => {
  it('is empty without FAQs, so the prompt has no hollow block', () => {
    expect(buildFaqBlock([])).toBe('');
  });

  it('lists the questions in the order given, so the cached prompt stays stable', () => {
    const block = buildFaqBlock([
      { question: 'איפה חונים?', answer: 'ברחוב' },
      { question: 'אפשר לשלם בכרטיס?', answer: 'כן' },
    ]);
    expect(block.indexOf('איפה חונים')).toBeLessThan(
      block.indexOf('אפשר לשלם'),
    );
    expect(block).toContain('unhandled_query');
  });
});
