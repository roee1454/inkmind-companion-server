import { describe, expect, it } from 'vitest';
import {
  BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION,
  DEPOSIT_NOTICE_HOURS,
  customerCancellationPolicyText,
  depositStaffSummary,
  isShortNoticeForDeposit,
} from './cancellation-policy.rules.js';

describe('cancellation policy', () => {
  it('words the customer-facing policy once, in order of how early the customer cancels (0 hours: no cutoff line)', () => {
    expect(customerCancellationPolicyText(48)).toBe(
      'מדיניות ביטולים:\n• ביטול יותר משבוע לפני התור — המקדמה עוברת לתור חדש או מוחזרת.\n• ביטול פחות משבוע לפני התור — המקדמה אינה מוחזרת.\n• ביטול ב-48 השעות האחרונות לפני התור מתבצע מול צוות הסטודיו.',
    );
    expect(customerCancellationPolicyText(0)).not.toContain('השעות האחרונות');
  });

  it('classifies notice against the one-week deposit window', () => {
    expect(isShortNoticeForDeposit(DEPOSIT_NOTICE_HOURS - 1)).toBe(true);
    expect(isShortNoticeForDeposit(DEPOSIT_NOTICE_HOURS)).toBe(false);
  });

  it('gives staff the policy context without the bot ever ruling on the deposit', () => {
    expect(depositStaffSummary(null, 10)).toBe('לא שולמה מקדמה');
    expect(depositStaffSummary(150, 72)).toBe(
      'שולמה מקדמה (₪150) — ביטול פחות משבוע מראש: לפי המדיניות המקדמה אינה מוחזרת (לבדיקתך)',
    );
    expect(depositStaffSummary(150, 200)).toContain('המקדמה להסדרה מול הלקוח');
    expect(BOT_DEPOSIT_FOLLOW_UP_INSTRUCTION).not.toMatch(
      /אינה מוחזרת|אינה ניתנת להחזר/,
    );
  });
});
