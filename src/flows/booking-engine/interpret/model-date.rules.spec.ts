import { describe, expect, it } from 'vitest';
import { calendarLines, modelSlotProblem } from './model-date.rules.js';

const saidAt = new Date(2026, 11, 23, 15, 0); // Wednesday
const none = { weekday: null, dayOfMonth: null };

describe('modelSlotProblem', () => {
  it('passes a slot that is real, ahead and in the form', () => {
    for (const slot of ['2026-12-31', '2026-12-31 14:00', '2027-01-11..2027-01-31 evening', 'earliest', '14:00']) {
      expect(modelSlotProblem(slot, none, saidAt)).toBeNull();
    }
  });

  it('says what is wrong', () => {
    expect(modelSlotProblem('חמישי', none, saidAt)).toContain('form');
    expect(modelSlotProblem('2027-02-30', none, saidAt)).toContain('not a date that exists');
    expect(modelSlotProblem('2026-12-22', none, saidAt)).toContain('before today');
    expect(modelSlotProblem('2028-12-31', none, saidAt)).toContain('more than a year');
    expect(modelSlotProblem('2027-01-31..2027-01-11', none, saidAt)).toContain('before the first');
    expect(modelSlotProblem('2026-12-30', { weekday: 'Thursday', dayOfMonth: null }, saidAt)).toContain('Wednesday');
    expect(modelSlotProblem('2027-01-14', { weekday: null, dayOfMonth: 15 }, saidAt)).toContain('15');
  });
});

describe('calendarLines', () => {
  it('lists today and the days after with their weekdays', () => {
    expect(calendarLines(saidAt).slice(0, 2)).toEqual(['2026-12-23 Wednesday', '2026-12-24 Thursday']);
  });
});
