import { describe, expect, it } from 'vitest';
import { addBotMinutes, nextBotTime, type BotSchedule } from './bot-hours.rules.js';

// Sunday to Thursday, 10:00 to 18:00 (local time; tests run with TZ=Asia/Jerusalem).
const week: BotSchedule = {
  mode: 'custom_hours',
  hours: [0, 1, 2, 3, 4].map((day) => ({ day, start: '10:00', end: '18:00' })),
};
const local = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe('bot hours', () => {
  it('always on is any time', () => {
    const t = local(2027, 1, 2, 3);
    expect(nextBotTime(t, { mode: 'always_on', hours: [] })).toEqual(t);
  });

  it('a message at night is answered at the next opening', () => {
    expect(nextBotTime(local(2027, 1, 3, 23), week)).toEqual(local(2027, 1, 4, 10));
    expect(nextBotTime(local(2027, 1, 4, 12), week)).toEqual(local(2027, 1, 4, 12));
  });

  it('Friday and Saturday are skipped', () => {
    // 2027-01-08 is a Friday.
    expect(nextBotTime(local(2027, 1, 8, 12), week)).toEqual(local(2027, 1, 10, 10));
  });

  it('a wait in bot hours continues the next working day', () => {
    expect(addBotMinutes(local(2027, 1, 4, 17), 120, week)).toEqual(local(2027, 1, 5, 11));
    expect(addBotMinutes(local(2027, 1, 7, 17), 120, week)).toEqual(local(2027, 1, 10, 11));
  });
});
