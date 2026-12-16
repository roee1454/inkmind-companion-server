import { describe, expect, it } from 'vitest';
import { staffCallDetailsOf } from './staff-attention.rules.js';

describe('staffCallDetailsOf', () => {
  it("shows the bot's explanation only for the current call", () => {
    expect(staffCallDetailsOf({ staffCallReason: 'complaint', staffCallContext: { reason: 'complaint', details: 'לא מרוצה' } })).toBe('לא מרוצה');
    expect(staffCallDetailsOf({ staffCallReason: 'complaint', staffCallContext: { reason: 'unhandled_query', details: 'ישן' } })).toBeNull();
    expect(staffCallDetailsOf({ staffCallReason: 'complaint', staffCallContext: null })).toBeNull();
  });
});
