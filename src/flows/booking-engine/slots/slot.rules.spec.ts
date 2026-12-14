import { describe, expect, it } from 'vitest';
import { EARLIEST, earliestOptions, inWeekOf, nearestAlternatives, nextDays, preferPartOfDay, readSlotWords, slotRuleProblem, withSameHour } from './slot.rules.js';

const local = (d: number, h: number, mo = 12, y = 2026) => new Date(y, mo - 1, d, h);

describe('slot rules', () => {
  const now = local(14, 10);

  it('R22: a day and an hour are an exact start; a day alone needs an hour', () => {
    expect(readSlotWords('ראשון ב־15', now)).toEqual({ kind: 'exact', start: local(20, 15) });
    expect(readSlotWords('ראשון', now)).toEqual({ kind: 'day', date: '2026-12-20' });
    expect(readSlotWords('מתישהו', now)).toEqual({ kind: 'unknown' });
  });

  it('"20.12" is a date, as the studio writes dates, and an hour can follow it; "14.30" is still a time', () => {
    expect(readSlotWords('20.12', now)).toEqual({ kind: 'day', date: '2026-12-20' });
    expect(readSlotWords('ראשון 20.12 ב14', now)).toEqual({ kind: 'exact', start: local(20, 14) });
    expect(readSlotWords('23.12 ב-11:00', now)).toEqual({ kind: 'exact', start: local(23, 11) });
    expect(readSlotWords('23.12 ב-14.30', now)).toEqual({ kind: 'exact', start: new Date(2026, 11, 23, 14, 30) });
    expect(readSlotWords('14.30', now)).toEqual({ kind: 'exact', start: new Date(2026, 11, 14, 14, 30) });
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
  it('offers only that part when it has three free times, else tops up with the closest others', () => {
    expect(preferPartOfDay(day, 'noon')).toEqual([at(12), at(13), at(14)]);
    expect(preferPartOfDay(day, 'afternoon')).toEqual([at(16), at(14), at(13)]);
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

describe('inWeekOf', () => {
  const now = new Date(2026, 11, 14, 20, 0);
  const tuesday = new Date(2026, 11, 22, 12, 0);
  const read = (text: string, previous: Date | null) => inWeekOf(readSlotWords(withSameHour(text, previous), now), text, previous, now);

  it('"move to Wednesday at the same time" is the Wednesday of the proposed slot\'s week', () => {
    expect(read('לרביעי באותה שעה', tuesday)).toEqual({ kind: 'exact', start: new Date(2026, 11, 23, 12, 0) });
    expect(read('ליום רביעי', tuesday)).toEqual({ kind: 'day', date: '2026-12-23' });
  });
  it('leaves words with a date or "next", and requests with no slot yet, as read', () => {
    expect(read('רביעי הבא', tuesday)).toEqual({ kind: 'day', date: '2026-12-23' });
    expect(read('רביעי 16.12', tuesday)).toEqual(readSlotWords('רביעי 16.12', now));
    expect(read('רביעי', null)).toEqual({ kind: 'day', date: '2026-12-16' });
  });
  it('never moves a day into the past', () => {
    expect(read('ראשון', new Date(2026, 11, 15, 12, 0))).toEqual({ kind: 'day', date: '2026-12-20' });
  });
});

describe('earliest free times (H4)', () => {
  it('reads "the earliest" and offers the first free time of the three earliest days', () => {
    expect(EARLIEST.test('מה הכי מוקדם שיש?')).toBe(true);
    expect(EARLIEST.test('ביום שלישי')).toBe(false);
    const at = (d: number, h: number) => new Date(2026, 11, d, h, 0);
    expect(earliestOptions([at(17, 12), at(16, 15), at(16, 10), at(18, 9), at(20, 11)])).toEqual([at(16, 10), at(17, 12), at(18, 9)]);
    expect(nextDays(new Date(2026, 11, 30, 9), 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });
});
