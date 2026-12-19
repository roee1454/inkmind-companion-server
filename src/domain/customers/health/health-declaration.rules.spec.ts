import { describe, expect, it } from 'vitest';
import {
  customerFieldsFromForm,
  HEALTH_DECLARATION_VALIDITY_DAYS,
  isHealthDeclarationValid,
} from './health-declaration.rules.js';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-09-18T12:00:00.000Z');
const signed = (daysAgo: number) =>
  new Date(now.getTime() - daysAgo * DAY).toISOString();

/** Ported from returning-customer-flow.test.ts (dynamic expiry). */
describe('isHealthDeclarationValid', () => {
  it('has a default of exactly 180 days', () => {
    expect(HEALTH_DECLARATION_VALIDITY_DAYS).toBe(180);
  });

  it('is valid 30 days after signing with the default 6 months (the legacy call passes only `now`)', () => {
    expect(isHealthDeclarationValid(signed(30), now)).toBe(true);
  });

  it('is valid exactly 180 days after signing and not on the 181st, for 6 months', () => {
    expect(isHealthDeclarationValid(signed(180), now)).toBe(true);
    expect(isHealthDeclarationValid(signed(180), 6, now)).toBe(true);
    expect(isHealthDeclarationValid(signed(181), now)).toBe(false);
    expect(isHealthDeclarationValid(signed(181), 6, now)).toBe(false);
  });

  it('supports 3 and 12 months', () => {
    expect(isHealthDeclarationValid(signed(80), 3, now)).toBe(true);
    expect(isHealthDeclarationValid(signed(100), 3, now)).toBe(false);
    expect(isHealthDeclarationValid(signed(300), 12, now)).toBe(true);
    expect(isHealthDeclarationValid(signed(370), 12, now)).toBe(false);
  });

  it('0 means every appointment needs a new declaration', () => {
    expect(isHealthDeclarationValid(signed(1), 0, now)).toBe(false);
  });

  it('-1 never expires once signed', () => {
    expect(isHealthDeclarationValid(signed(1000), -1, now)).toBe(true);
  });

  it('is false for no date or an unreadable one', () => {
    expect(isHealthDeclarationValid(null)).toBe(false);
    expect(isHealthDeclarationValid(undefined)).toBe(false);
    expect(isHealthDeclarationValid('invalid-date')).toBe(false);
  });
});

describe('customerFieldsFromForm', () => {
  it('replaces the WhatsApp name with the full name from the form', () => {
    expect(customerFieldsFromForm({ name: 'Dani 🔥', email: null }, { name: ' דני  כהן ', email: null })).toEqual({ name: 'דני כהן' });
  });

  it('adds a missing email and keeps an existing one', () => {
    expect(customerFieldsFromForm({ name: 'דני כהן', email: null }, { name: 'דני כהן', email: 'd@x.co' })).toEqual({ email: 'd@x.co' });
    expect(customerFieldsFromForm({ name: 'דני כהן', email: 'old@x.co' }, { name: 'דני כהן', email: 'd@x.co' })).toEqual({});
  });
});
