import { describe, expect, it } from 'vitest';
import { counterLooksCloned, parseOrigins } from './passkeys.rules.js';

describe('parseOrigins', () => {
  it('splits, trims and drops empty entries', () => {
    expect(
      parseOrigins(' https://a.example , ,android:apk-key-hash:x '),
    ).toEqual(['https://a.example', 'android:apk-key-hash:x']);
  });
  it('is empty when unset', () => {
    expect(parseOrigins(undefined)).toEqual([]);
  });
});

describe('counterLooksCloned', () => {
  it('accepts an authenticator that always reports 0', () => {
    expect(counterLooksCloned(0, 0)).toBe(false);
    expect(counterLooksCloned(0, 0)).toBe(false);
  });
  it('accepts a growing counter', () => {
    expect(counterLooksCloned(4, 5)).toBe(false);
  });
  it('rejects a counter that did not grow', () => {
    expect(counterLooksCloned(5, 5)).toBe(true);
    expect(counterLooksCloned(5, 3)).toBe(true);
  });
});
