import {
  dateTimeLabel,
  minutesOfDay,
  minutesToTime,
  timeOfDay,
  timeToMinutes,
  weekdayName,
} from './date-utils.js';

describe('date-utils', () => {
  it('reads the local wall clock of a date', () => {
    const d = new Date(2026, 6, 26, 9, 5);
    expect(minutesOfDay(d)).toBe(545);
    expect(timeOfDay(d)).toBe('09:05');
    expect(dateTimeLabel(d)).toBe('2026-07-26 09:05');
  });

  it('converts between HH:MM and minutes', () => {
    expect(timeToMinutes('13:30')).toBe(810);
    expect(minutesToTime(810)).toBe('13:30');
  });

  it('names weekdays from Sunday', () => {
    expect(weekdayName(0)).toBe('ראשון');
    expect(weekdayName(6)).toBe('שבת');
    expect(weekdayName(9)).toBe('9');
  });
});
