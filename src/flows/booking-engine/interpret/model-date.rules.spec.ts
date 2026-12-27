import { describe, expect, it } from 'vitest';
import { bareHour, calendarLines, modelSlotProblem } from './model-date.rules.js';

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

describe('BC-162: a bare number after "ב" is an hour when the day is known without it', () => {
  it('reads the hour when the message names the day', () => {
    expect(bareHour('אז ראשון ב15', false)).toBe(15);
    expect(bareHour('תודה, אז רביעי ב-13, סגור', false)).toBe(13);
    expect(bareHour('מחר ב־10 מתאים?', false)).toBe(10);
  });

  it('reads the hour when a time is on the table', () => {
    expect(bareHour('כן, אבל אפשר ב-13 במקום?', true)).toBe(13);
    expect(bareHour('כן, אבל אפשר ב-13 במקום?', false)).toBeNull();
  });

  it('leaves a date a date', () => {
    for (const said of ['רביעי ב-13.1', 'אפשר ב-13 לחודש?', 'ב-13 בינואר', 'ב13/1 בבוקר', 'ביום רביעי ה-13', 'אפשר ב-25 במקום?', 'ב-130 שקל']) {
      expect(bareHour(said, true)).toBeNull();
    }
  });

  it('sends the 13th of the month back as 13:00', () => {
    const said = { weekday: null, dayOfMonth: 13, said: 'כן, אבל אפשר ב-13 במקום?', dayOnTable: true };
    expect(modelSlotProblem('2027-01-13', said, saidAt)).toContain('that is the hour');
    expect(modelSlotProblem('2027-01-13 12:00', said, saidAt)).toContain('that is the hour');
    // The fixed answer passes, though the model still names 13 as the day of the month.
    expect(modelSlotProblem('2026-12-30 13:00', said, saidAt)).toBeNull();
    expect(modelSlotProblem('2027-01-13 13:00', said, saidAt)).toBeNull();
    // "ב-5" is five in the afternoon.
    expect(modelSlotProblem('2027-01-05', { weekday: null, dayOfMonth: null, said: 'שלישי ב-5', dayOnTable: false }, saidAt)).toContain('that is the hour');
    expect(modelSlotProblem('2026-12-29 17:00', { weekday: null, dayOfMonth: null, said: 'שלישי ב-5', dayOnTable: false }, saidAt)).toBeNull();
  });

  it('says nothing with no day known, or with no message', () => {
    expect(modelSlotProblem('2027-01-13', { weekday: null, dayOfMonth: 13, said: 'אפשר ב-13?', dayOnTable: false }, saidAt)).toBeNull();
    expect(modelSlotProblem('2027-01-13', { weekday: null, dayOfMonth: 13 }, saidAt)).toBeNull();
  });
});

describe('calendarLines', () => {
  it('lists today and the days after with their weekdays', () => {
    expect(calendarLines(saidAt).slice(0, 2)).toEqual(['2026-12-23 Wednesday', '2026-12-24 Thursday']);
  });
});
