import { describe, expect, it } from 'vitest';
import { nearestAlternatives, readSlotWords, slotRuleProblem } from './slot.rules.js';

const local = (d: number, h: number, mo = 12, y = 2026) => new Date(y, mo - 1, d, h);

describe('slot rules', () => {
  const now = local(14, 10);

  it('R22: a day and an hour are an exact start; a day alone needs an hour', () => {
    expect(readSlotWords('ראשון ב־15', now)).toEqual({ kind: 'exact', start: local(20, 15) });
    expect(readSlotWords('ראשון', now)).toEqual({ kind: 'day', date: '2026-12-20' });
    expect(readSlotWords('מתישהו', now)).toEqual({ kind: 'unknown' });
  });

  it('R30 and R33: not today, not beyond the horizon', () => {
    expect(slotRuleProblem(local(14, 18), now, 90)).toBe('same_day');
    expect(slotRuleProblem(local(14, 9), now, 90)).toBe('past');
    expect(slotRuleProblem(local(15, 9), now, 90)).toBeNull();
    expect(slotRuleProblem(new Date(2027, 4, 20, 12), now, 90)).toBe('beyond_horizon');
  });

  it('R23: alternatives are the closest, the same day first', () => {
    const asked = local(20, 13);
    const free = [local(21, 13), local(20, 17), local(20, 11), local(22, 12), local(20, 10)];
    expect(nearestAlternatives(asked, free)).toEqual([local(20, 11), local(20, 10), local(20, 17)]);
    expect(nearestAlternatives(asked, [local(22, 13), local(21, 16), local(21, 13)])).toEqual([local(21, 13), local(21, 16), local(22, 13)]);
  });
});
