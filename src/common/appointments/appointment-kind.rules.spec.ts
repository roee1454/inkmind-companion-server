import { describe, expect, it } from 'vitest';
import { kindOf } from './appointment-kind.rules.js';

describe('kindOf', () => {
  it('prefers kind if explicitly set', () => {
    expect(kindOf({ kind: 'session', type: 'sketch' })).toBe('session');
    expect(kindOf({ kind: 'consultation', type: 'tattoo' })).toBe('consultation');
    expect(kindOf({ kind: 'touch_up', type: 'sketch' })).toBe('touch_up');
  });

  it('falls back to legacy type if kind is null or undefined', () => {
    expect(kindOf({ kind: null as any, type: 'sketch' })).toBe('consultation');
    expect(kindOf({ kind: null as any, type: 'tattoo' })).toBe('session');
    expect(kindOf({ kind: undefined as any, type: 'tattoo' })).toBe('session');
  });
});
