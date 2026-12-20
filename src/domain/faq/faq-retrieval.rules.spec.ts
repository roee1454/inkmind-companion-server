import { describe, expect, it } from 'vitest';
import { groundedFaq, scoreFaq, type FaqEntry } from './faq-retrieval.rules.js';

const faq: FaqEntry[] = [
  { question: 'אפשר לשלם באשראי?', answer: 'כן, אפשר לשלם באשראי בסטודיו.' },
  {
    question: 'כמה זמן לוקחת ההחלמה?',
    answer: 'ההחלמה לוקחת בין שבועיים לארבעה שבועות.',
  },
  { question: 'אפשר להביא חבר?', answer: 'כן, חבר אחד.' },
  { question: 'איפה החניה?', answer: 'יש חניה ברחוב מאחורי הסטודיו.' },
];
const best = (asked: string) => scoreFaq(asked, faq)[0]!;

describe('scoreFaq', () => {
  it('finds the entry whose words cover the question, through Hebrew prefixes and forms', () => {
    expect(best('אפשר באשראי?')).toMatchObject({ index: 0 });
    expect(best('אפשר באשראי?').score).toBeGreaterThanOrEqual(0.8);
    expect(best('כמה זמן לוקח להחלים?')).toMatchObject({ index: 1 });
    expect(best('אפשר להביא חבר?')).toMatchObject({ index: 2 });
    expect(best('יש חניה ליד הסטודיו?')).toMatchObject({ index: 3 });
  });
  it('scores a question the FAQ does not hold low', () => {
    expect(best('כמה עולה קעקוע של דרקון על הכתף?').score).toBeLessThan(0.3);
    expect(best('אתם עובדים בשבת?').score).toBeLessThan(0.5);
  });
  it('scores nothing for an empty question or an empty FAQ', () => {
    expect(scoreFaq('', faq).every((s) => s.score === 0)).toBe(true);
    expect(scoreFaq('אפשר באשראי?', [])).toEqual([]);
  });
});

describe('groundedFaq', () => {
  it('keeps an entry the interpreter named when the question is covered', () => {
    expect(
      groundedFaq([1], 'אפשר באשראי?', faq, { questionIntent: true }),
    ).toEqual([1]);
  });
  it('drops an entry the interpreter named that does not cover the question', () => {
    expect(
      groundedFaq([2], 'כמה עולה קעקוע של דרקון על הכתף?', faq, {
        questionIntent: true,
      }),
    ).toEqual([]);
  });
  it('takes the best entry when none was named, only for a sure match on a question', () => {
    expect(
      groundedFaq([], 'אפשר באשראי?', faq, { questionIntent: true }),
    ).toEqual([1]);
    expect(
      groundedFaq([], 'אפשר באשראי?', faq, { questionIntent: false }),
    ).toEqual([]);
    expect(
      groundedFaq([], 'אתם עובדים בשבת?', faq, { questionIntent: true }),
    ).toEqual([]);
  });
  it('ignores a number outside the list', () => {
    expect(
      groundedFaq([9], 'אפשר באשראי?', faq, { questionIntent: true }),
    ).toEqual([]);
  });
});
