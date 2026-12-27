import { describe, expect, it } from 'vitest';
import { dayOptions, earliestOptions, hasPartOfDay, nearestAlternatives, nextDays, preferPartOfDay, readSlotWords, slotRuleProblem, slotWordsLabel } from './slot.rules.js';

const local = (d: number, h: number, mo = 12, y = 2026) => new Date(y, mo - 1, d, h);

describe('slot rules', () => {
  const now = local(14, 10);

  it('reads each form of slotText (BC-096)', () => {
    expect(readSlotWords('2026-12-20 15:00')).toEqual({ kind: 'exact', start: local(20, 15) });
    expect(readSlotWords('2026-12-20')).toEqual({ kind: 'day', date: '2026-12-20' });
    expect(readSlotWords('2026-12-20 evening')).toEqual({ kind: 'day', date: '2026-12-20', timeOfDay: 'evening' });
    expect(readSlotWords('2026-12-20 from 17:00')).toEqual({ kind: 'day', date: '2026-12-20', fromHour: 17 });
    expect(readSlotWords('2026-12-20..2026-12-22 morning')).toEqual({ kind: 'range', dates: ['2026-12-20', '2026-12-21', '2026-12-22'], timeOfDay: 'morning' });
    expect(readSlotWords('2026-12-20|2026-12-22')).toEqual({ kind: 'choices', dates: ['2026-12-20', '2026-12-22'] });
    // BC-161: the hours said with several days are kept.
    expect(readSlotWords('2026-12-20|2026-12-22 afternoon')).toEqual({ kind: 'choices', dates: ['2026-12-20', '2026-12-22'], timeOfDay: 'afternoon' });
    expect(readSlotWords('2026-12-20|2026-12-22 14:00')).toEqual({ kind: 'choices', dates: ['2026-12-20', '2026-12-22'], fromHour: 14 });
    expect(readSlotWords('2026-12-20..2026-12-21 14:00')).toEqual({ kind: 'range', dates: ['2026-12-20', '2026-12-21'], fromHour: 14 });
    expect(readSlotWords('earliest')).toEqual({ kind: 'earliest' });
    // Customer words are not read by the code any more.
    expect(readSlotWords('ראשון ב־15')).toEqual({ kind: 'unknown' });
    expect(readSlotWords('2026-12-20 25:00')).toEqual({ kind: 'unknown' });
  });

  it('B-37: an hour with no day is read on the day talked about, else the day is asked', () => {
    expect(readSlotWords('14:30')).toEqual({ kind: 'hour_only' });
    expect(readSlotWords('14:30', local(22, 10))).toEqual({ kind: 'exact', start: new Date(2026, 11, 22, 14, 30) });
    expect(readSlotWords('morning', local(22, 12))).toEqual({ kind: 'day', date: '2026-12-22', timeOfDay: 'morning' });
  });

  it('B-19: a date that does not exist is said back, never rolled into the next month', () => {
    expect(readSlotWords('2027-02-30')).toEqual({ kind: 'no_such_date', said: '30.2' });
    expect(readSlotWords('2027-04-31 12:00')).toEqual({ kind: 'no_such_date', said: '31.4' });
  });

  it('writes a slot the way staff read it', () => {
    expect(slotWordsLabel('2026-12-31 14:00')).toBe('31.12 ב־14:00');
    expect(slotWordsLabel('2027-01-11..2027-01-31 evening')).toBe('11.1 עד 31.1 בערב');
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
    expect(nearestAlternatives(asked, free)).toEqual([local(20, 10), local(20, 11), local(20, 17)]);
    expect(nearestAlternatives(asked, [local(22, 13), local(21, 16), local(21, 13)])).toEqual([local(21, 13), local(21, 16), local(22, 13)]);
  });
});

describe('preferPartOfDay', () => {
  const at = (h: number) => new Date(2026, 11, 22, h, 0);
  const day = [9, 10, 11, 12, 13, 14, 16].map(at);
  it('puts the hours of the named part of the day first ("בצהריים" = 12 to 15)', () => {
    expect(preferPartOfDay(day, 'noon').slice(0, 3)).toEqual([at(12), at(13), at(14)]);
  });
  it('offers only that part when it has three free times, else tops up with the closest others', () => {
    expect(preferPartOfDay(day, 'noon')).toEqual([at(12), at(13), at(14)]);
    expect(preferPartOfDay(day, 'afternoon')).toEqual([at(16), at(14), at(13)]);
  });
  it('keeps the order when no part is named', () => {
    expect(preferPartOfDay(day, undefined)).toEqual(day);
  });
  it('BC-161: "after 13:00" with no part of the day named is from that hour on', () => {
    expect(preferPartOfDay(day, undefined, 13)).toEqual([at(13), at(14), at(16)]);
  });
});

describe('dayOptions (BC-161)', () => {
  const at = (d: number, h: number) => new Date(2026, 11, d, h, 0);
  const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17];
  const sunday = hours.map((h) => at(20, h));
  const tuesday = hours.map((h) => at(22, h));
  it('offers the first six starts of one day, and only the hours asked for when they are named', () => {
    expect(dayOptions(sunday, undefined)).toEqual(sunday.slice(0, 6));
    expect(dayOptions(sunday, undefined, 13)).toEqual([13, 14, 15, 16, 17].map((h) => at(20, h)));
  });
  it('gives each named day its share, in the hours asked for', () => {
    expect(dayOptions([...sunday, ...tuesday], 'afternoon')).toEqual([at(20, 15), at(20, 16), at(20, 17), at(22, 15), at(22, 16), at(22, 17)]);
    expect(dayOptions([...sunday, ...tuesday], undefined)).toEqual([at(20, 9), at(20, 10), at(20, 11), at(22, 9), at(22, 10), at(22, 11)]);
  });
  it('leaves out a day with nothing in those hours when another day has them', () => {
    expect(dayOptions([at(20, 9), at(20, 10), ...tuesday], 'afternoon')).toEqual([at(22, 15), at(22, 16), at(22, 17)]);
    // No day has them: the closest hours of each, and the caller says so (B-38).
    expect(dayOptions([at(20, 9), at(20, 10), at(22, 11)], 'evening')).toEqual([at(20, 9), at(20, 10), at(22, 11)]);
  });
});

describe('earliest free times (H4)', () => {
  it('offers the first free time of the three earliest days', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h, 0);
    expect(earliestOptions([at(17, 12), at(16, 15), at(16, 10), at(18, 9), at(20, 11)])).toEqual([at(16, 10), at(17, 12), at(18, 9)]);
    expect(nextDays(new Date(2026, 11, 30, 9), 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('part of the day', () => {
  it('B-38: whether the part of the day asked for has anything', () => {
    expect(hasPartOfDay([local(18, 10), local(18, 11)], 'evening')).toBe(false);
    expect(hasPartOfDay([local(18, 19)], 'evening')).toBe(true);
    expect(hasPartOfDay([local(18, 16)], 'afternoon', 17)).toBe(false);
    // BC-161: an hour alone counts too.
    expect(hasPartOfDay([local(18, 10)], undefined, 13)).toBe(false);
    expect(hasPartOfDay([local(18, 13)], undefined, 13)).toBe(true);
  });
});
