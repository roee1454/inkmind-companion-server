import { describe, expect, it } from 'vitest';
import {
  buildFaqBlock,
  FAQ_BLOCK_MAX_CHARS,
  FAQ_BLOCK_MAX_ITEMS,
} from './faq-block.rules.js';

describe('buildFaqBlock', () => {
  it('is empty without FAQs', () => {
    expect(buildFaqBlock([])).toBe('');
  });

  it('lists each question with its answer', () => {
    const block = buildFaqBlock([{ question: 'יש חניה?', answer: 'כן, ברחוב.' }]);
    expect(block).toContain('ש: יש חניה?');
    expect(block).toContain('ת: כן, ברחוב.');
  });

  it('is identical for the same input', () => {
    const faqs = [{ question: 'א', answer: 'ב' }];
    expect(buildFaqBlock(faqs)).toBe(buildFaqBlock([...faqs]));
  });

  it('skips blank entries', () => {
    expect(buildFaqBlock([{ question: ' ', answer: 'x' }])).toBe('');
  });

  it('caps the number of entries and the size', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      question: `שאלה ${i}`,
      answer: 'תשובה',
    }));
    expect(buildFaqBlock(many).match(/<faq>/g)!.length).toBeLessThanOrEqual(
      FAQ_BLOCK_MAX_ITEMS,
    );
    const long = Array.from({ length: 20 }, (_, i) => ({
      question: `ש${i}`,
      answer: 'ת'.repeat(1000),
    }));
    expect(buildFaqBlock(long).length).toBeLessThan(FAQ_BLOCK_MAX_CHARS + 600);
  });
});
