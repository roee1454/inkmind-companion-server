import { describe, expect, it } from 'vitest';
import { asksBack, bareHour, freeWindows, onDay, QUIET_HOLD_DAYS, quietHoldUntil } from './probe.rules.js';
import { readSlotWords } from './slot.rules.js';

const at = (h: number, m = 0) => new Date(2027, 0, 12, h, m);

describe('calendar probe (BC-085)', () => {
  it('merges free starts into stretches that end with the last session', () => {
    const starts = [at(10), at(10, 30), at(11), at(15), at(15, 30)];
    expect(freeWindows(starts, 120).map((w) => [w.from.getHours() * 60 + w.from.getMinutes(), w.to.getHours() * 60 + w.to.getMinutes()])).toEqual([
      [600, 780],
      [900, 1050],
    ]);
  });

  it('keeps a free time quietly until the slot itself or a week, whichever is first', () => {
    const now = new Date(2027, 0, 1, 9);
    expect(quietHoldUntil(new Date(2027, 0, 3, 14), now)).toEqual(new Date(2027, 0, 3, 14));
    expect(quietHoldUntil(new Date(2027, 1, 3, 14), now)).toEqual(new Date(now.getTime() + QUIET_HOLD_DAYS * 86_400_000));
  });

  it('writes an hour on a day as words the date resolver reads back', () => {
    const words = readSlotWords(onDay(at(14)), new Date(2027, 0, 5, 9));
    expect(words).toEqual({ kind: 'exact', start: at(14) });
  });

  it('asks back only for a day without an hour, hours, days or unclear words', () => {
    expect(asksBack({ kind: 'day_open', date: '2027-01-12', partFull: false })).toBe(true);
    expect(asksBack({ kind: 'free', start: at(14), staffId: 's', artist: null })).toBe(false);
    expect(asksBack({ kind: 'mismatch', start: null, date: '2027-01-12', artist: null, why: 'unreadable' })).toBe(false);
  });

  it('reads a bare hour said after a day, the afternoon for small numbers', () => {
    expect(bareHour('ב-14')).toEqual({ hours: 14, minutes: 0 });
    expect(bareHour('בשעה 2')).toEqual({ hours: 14, minutes: 0 });
    expect(bareHour('16:30')).toEqual({ hours: 16, minutes: 30 });
    expect(bareHour('ב-14 לחודש')).toBeNull();
    expect(bareHour('ב-30')).toBeNull();
  });
});
