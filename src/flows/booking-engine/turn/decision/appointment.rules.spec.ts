import { describe, expect, it } from 'vitest';
import { appointmentNamed, newSlotWords, samePerson } from './appointment.rules.js';

const friday = new Date(2026, 11, 25, 10, 0);
const sunday = new Date(2026, 11, 27, 12, 0);

describe('samePerson', () => {
  it('is the same person said in fewer or more words', () => {
    expect(samePerson('חברה שלי שירן', 'שירן')).toBe(true);
    expect(samePerson('הבן שלי', 'הבן שלי, יואב')).toBe(true);
    expect(samePerson('החבר שלי', 'חבר שלי')).toBe(true);
    expect(samePerson('הבן הגדול', 'הבן הקטן')).toBe(false);
    expect(samePerson('שירן', 'נועה')).toBe(false);
    expect(samePerson('שלי', 'שירן')).toBe(false);
  });
});

describe('appointmentNamed', () => {
  const list = [
    { id: 'mine', start: friday, participant: null },
    { id: 'hers', start: friday, participant: 'חברה שלי שירן' },
    { id: 'later', start: sunday, participant: null },
  ];
  it('is the one of the person named, else the one on the day named', () => {
    expect(appointmentNamed(list, 'שירן', null)).toBe('hers');
    expect(appointmentNamed(list, null, '2026-12-27')).toBe('later');
    expect(appointmentNamed(list, null, '2026-12-25')).toBeNull();
    expect(appointmentNamed(list, 'נועה', null)).toBeNull();
  });
  it('while moving, a day with another hour is the new time and names none', () => {
    expect(appointmentNamed(list, null, '2026-12-27 16:00', true)).toBeNull();
    expect(appointmentNamed(list, null, '2026-12-27', true)).toBe('later');
    expect(appointmentNamed(list, 'שירן', '2026-12-27 16:00', true)).toBe('hers');
  });
});

describe('newSlotWords', () => {
  it('is the new time, with the day of the appointment for an hour alone', () => {
    expect(newSlotWords('2026-12-27 16:00', friday)).toBe('2026-12-27 16:00');
    expect(newSlotWords('16:00', friday)).toBe('2026-12-25 16:00');
    expect(newSlotWords('evening', friday)).toBe('2026-12-25 evening');
    expect(newSlotWords('2026-12-27', friday)).toBe('2026-12-27');
    expect(newSlotWords('earliest', friday)).toBe('earliest');
  });
  it('is nothing when the words only name the appointment', () => {
    expect(newSlotWords('2026-12-25', friday)).toBeNull();
    expect(newSlotWords('2026-12-25 10:00', friday)).toBeNull();
    expect(newSlotWords('את של שישי', friday)).toBeNull();
    expect(newSlotWords(null, friday)).toBeNull();
  });
});
