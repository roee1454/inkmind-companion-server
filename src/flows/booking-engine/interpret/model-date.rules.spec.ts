import { describe, expect, it } from 'vitest';
import { readSlotWords } from '../slots/slot.rules.js';
import { NOT_UNDERSTOOD } from './interpretation.rules.js';
import { calendarLines, withModelDate } from './model-date.rules.js';

// Wednesday.
const said = new Date(2026, 11, 23, 15, 18);
const read = (slotText: string, slotFrom: string | null, slotTo = slotFrom) => withModelDate({ ...NOT_UNDERSTOOD, slotText, slotFrom, slotTo }, said).slotText!;
const slot = (slotText: string, slotFrom: string, slotTo = slotFrom) => readSlotWords(read(slotText, slotFrom, slotTo), said);

describe('withModelDate (BC-094)', () => {
  it('gives the code the model day for words it cannot read', () => {
    expect(slot('יום חמישי בשבוע הבא', '2026-12-31')).toEqual({ kind: 'day', date: '2026-12-31' });
    expect(slot('חמישי שבוע הבא', '2026-12-31')).toEqual({ kind: 'day', date: '2026-12-31' });
    expect(slot('ה-15', '2027-01-15')).toEqual({ kind: 'day', date: '2027-01-15' });
    expect(slot('בתאריך 5.1', '2027-01-05')).toEqual({ kind: 'day', date: '2027-01-05' });
  });

  it('gives a stretch: "אחרי ה-10 בינואר" starts on the 11th', () => {
    const range = slot('אחרי ה-10 בינואר', '2027-01-11', '2027-01-31');
    expect(range).toMatchObject({ kind: 'range' });
    expect(range.kind === 'range' && [range.dates[0], range.dates.at(-1), range.dates.length]).toEqual(['2027-01-11', '2027-01-31', 21]);
  });

  it('keeps the words the code reads the same way, exact hour included', () => {
    expect(read('מחר בשתיים', '2026-12-24')).toBe('מחר בשתיים');
    expect(read('שבוע הבא', '2026-12-27', '2027-01-02')).toBe('שבוע הבא');
  });

  it('prefers the model where the code reads other days, without the exact hour: the customer picks one', () => {
    expect(slot('תחילת ינואר', '2027-01-01', '2027-01-07')).toMatchObject({ kind: 'range' });
    expect(slot('חמישי שבוע הבא ב-15:00', '2026-12-31')).toMatchObject({ kind: 'day', date: '2026-12-31', fromHour: 15 });
    expect(slot('חמישי שבוע הבא בבוקר', '2026-12-31')).toMatchObject({ kind: 'day', date: '2026-12-31', timeOfDay: 'morning' });
  });

  it('ignores dates that are past, too far, not dates, out of order, or disagree with the words', () => {
    for (const [words, from, to] of [
      ['חמישי שבוע הבא', '2026-12-30', '2026-12-30'],
      ['ה-15', '2027-01-16', '2027-01-16'],
      ['שלישי שאחרי', '2026-12-22', '2026-12-22'],
      ['ה-15', '2028-01-15', '2028-01-15'],
      ['ה-30', '2027-02-30', '2027-02-30'],
      ['ה-15', 'ב-15', 'ב-15'],
      ['מתישהו', '2027-01-10', '2027-01-01'],
      ['מתישהו', '2027-01-01', '2027-06-01'],
    ] as const)
      expect(read(words, from, to)).toBe(words);
  });

  it('leaves to the code what only the code knows', () => {
    for (const words of ['באותו יום', 'אחרי החגים', 'הכי מוקדם שיש', 'ראשון או שלישי', '30.2']) expect(read(words, '2026-12-31')).toBe(words);
  });

  it('lists today and the coming days with their weekday', () => {
    expect(calendarLines(said).slice(0, 2)).toEqual(['2026-12-23 Wednesday', '2026-12-24 Thursday']);
    expect(calendarLines(said)).toHaveLength(60);
  });
});
