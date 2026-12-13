import { describe, expect, it } from 'vitest';
import { normalizeCustomerText } from './burst.rules.js';

describe('normalizeCustomerText', () => {
  it('drops zero-width and bidi marks inside a word', () => {
    expect(normalizeCustomerText('נפ\u200bוח ויש מוג\u200dלה')).toBe(
      'נפוח ויש מוגלה',
    );
    expect(normalizeCustomerText('\u202bשרוול\u202c\u200f')).toBe('שרוול');
  });

  it('drops Hebrew points', () => {
    expect(normalizeCustomerText('ש\u05b7\u05c1ר\u05b0וו\u05bcל')).toBe(
      'שרוול',
    );
  });

  it('writes every quote mark one way', () => {
    expect(normalizeCustomerText('25 ס״מ, 25 ס”מ, 25 ס׳׳מ, 25 ס’מ')).toBe(
      `25 ס"מ, 25 ס"מ, 25 ס"מ, 25 ס'מ`,
    );
  });

  it('turns odd spaces into plain ones', () => {
    expect(normalizeCustomerText('חצי\u00a0שרוול')).toBe('חצי שרוול');
  });
});
