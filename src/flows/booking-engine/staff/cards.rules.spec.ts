import { describe, expect, it } from 'vitest';
import { cardActionSchema, rejectionText } from './cards.rules.js';

describe('card actions', () => {
  it('reads an estimate and refuses a range upside down', () => {
    expect(cardActionSchema.parse({ action: 'estimate', estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 } })).toMatchObject({
      estimate: { sessions: 1 },
    });
    expect(cardActionSchema.safeParse({ action: 'estimate', estimate: { priceMin: 900, priceMax: 800, durationMinutes: 60, deposit: 200 } }).success).toBe(false);
  });
  it('BC-174: refuses an estimate with no length, no deposit, or a deposit above the price', () => {
    const estimate = { priceMin: 800, priceMax: 900, durationMinutes: 60, deposit: 100 };
    const ok = (over: object) => cardActionSchema.safeParse({ action: 'estimate', estimate: { ...estimate, ...over } }).success;
    expect(ok({ deposit: 0 })).toBe(true);
    expect(ok({ deposit: undefined })).toBe(false);
    expect(ok({ durationMinutes: undefined })).toBe(false);
    expect(ok({ deposit: 901 })).toBe(false);
  });
  it('sends a fixed reason, or the staff text as written for "other"', () => {
    expect(rejectionText({ action: 'reject', reason: 'slot_reserved' })).toContain('כבר שמור');
    expect(rejectionText({ action: 'reject', reason: 'other', text: 'רואי בחופש באותו שבוע' })).toBe('רואי בחופש באותו שבוע');
    expect(rejectionText({ action: 'reject', reason: 'other' })).toBeNull();
  });
});
