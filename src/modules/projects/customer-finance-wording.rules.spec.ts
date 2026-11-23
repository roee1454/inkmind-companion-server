import { describe, expect, it } from 'vitest';
import {
  balanceLine,
  depositCreditLine,
  perSessionDepositNote,
} from './customer-finance-wording.rules.js';

describe('customer-finance-wording.rules', () => {
  it('formats depositCreditLine for last_session and per-session', () => {
    expect(depositCreditLine(300, 'last_session')).toContain('המפגש האחרון');
    expect(depositCreditLine(300, 'per_session' as any)).toContain('המפגש שלה');
  });

  it('formats perSessionDepositNote for required vs optional', () => {
    expect(perSessionDepositNote('required')).toContain('לכל מפגש נגבית מקדמה משלו');
    expect(perSessionDepositNote('one_time' as any)).toContain('המקדמה נגבית פעם אחת');
  });

  it('formats balanceLine correctly', () => {
    expect(balanceLine({ due: 500, credit: 0 })).toContain('יתרה לתשלום על סשנים שהסתיימו: ₪500');
    expect(balanceLine({ due: 0, credit: 200 })).toContain('לזכות הלקוח: ₪200');
    expect(balanceLine({ due: 0, credit: 0 })).toBeNull();
  });
});
