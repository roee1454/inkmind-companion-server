import { describe, expect, it } from 'vitest';
import { customerCancellationPolicyText } from './cancellation-policy.rules.js';

describe('cancellation policy', () => {
  it('words the customer-facing policy once, in order of how early the customer cancels (0 hours: no cutoff line)', () => {
    expect(customerCancellationPolicyText(48)).toBe(
      'מדיניות ביטולים:\n• ביטול יותר משבוע לפני התור — המקדמה עוברת לתור חדש או מוחזרת.\n• ביטול פחות משבוע לפני התור — המקדמה אינה מוחזרת.\n• ביטול ב-48 השעות האחרונות לפני התור מתבצע מול צוות הסטודיו.',
    );
    expect(customerCancellationPolicyText(0)).not.toContain('השעות האחרונות');
  });
});
