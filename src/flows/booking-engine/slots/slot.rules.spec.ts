import { describe, expect, it } from 'vitest';
import { nearestAlternatives, preferPartOfDay, readSlotWords, slotRuleProblem, withSameHour } from './slot.rules.js';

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

describe('preferPartOfDay', () => {
  const at = (h: number) => new Date(2026, 11, 22, h, 0);
  const day = [9, 10, 11, 12, 13, 14, 16].map(at);
  it('puts the hours of the named part of the day first ("בצהריים" = 12 to 15)', () => {
    expect(preferPartOfDay(day, 'noon').slice(0, 3)).toEqual([at(12), at(13), at(14)]);
  });
  it('keeps the order when no part is named', () => {
    expect(preferPartOfDay(day, undefined)).toEqual(day);
  });
  it('reads the part of the day from the words', () => {
    const words = readSlotWords('יום שלישי הבא בצהריים', new Date(2026, 11, 14, 20, 0));
    expect(words).toMatchObject({ kind: 'day', timeOfDay: 'noon' });
  });
});

describe('withSameHour', () => {
  it('reads "באותה שעה" as the hour of the slot the request had', () => {
    const text = withSameHour('יום רביעי באותה שעה', new Date(2026, 11, 22, 10, 0));
    expect(readSlotWords(text, new Date(2026, 11, 14, 20, 0))).toEqual({ kind: 'exact', start: new Date(2026, 11, 16, 10, 0) });
  });
  it('leaves other words alone', () => {
    expect(withSameHour('יום רביעי', new Date(2026, 11, 22, 10, 0))).toBe('יום רביעי');
  });
});
