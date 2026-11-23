import {
  daySummary,
  readyProposal,
  recommendSlots,
  slotToRange,
} from './availability.rules.js';

describe('recommendSlots', () => {
  const day = ['10:00', '10:30', '11:00', '12:00', '14:00', '16:00', '18:00'];

  it('spreads three slots over morning, afternoon and evening', () => {
    expect(recommendSlots(day, 120)).toEqual(['10:00', '14:00', '18:00']);
  });

  it('fills up to three when the spacing leaves fewer', () => {
    expect(recommendSlots(['10:00', '10:30', '11:00'], 60)).toEqual([
      '10:00',
      '10:30',
      '11:00',
    ]);
  });

  it('offers what exists when only one slot is free', () => {
    expect(recommendSlots(['15:00'], 120)).toEqual(['15:00']);
  });
});

describe('daySummary and readyProposal', () => {
  it('says a day is free from the first window start to the last window end', () => {
    expect(
      daySummary({
        dayName: 'ראשון',
        date: '2026-12-06',
        isEntireDayFree: true,
        workWindow: { start: 600, end: 1080 },
        recommended: [],
        freeCount: 16,
      }),
    ).toBe('ראשון (06.12): פנוי כל היום מ-10:00 עד 18:00');
  });

  it('lists the recommended hours out of the free ones otherwise', () => {
    expect(
      daySummary({
        dayName: 'שני',
        date: '2026-12-07',
        isEntireDayFree: false,
        workWindow: { start: 600, end: 1080 },
        recommended: ['10:00', '14:00'],
        freeCount: 5,
      }),
    ).toBe('שני (07.12): 10:00 או 14:00 (מתוך 5 משבצות פנויות)');
  });

  it('proposes the first three days, and says so when there are none', () => {
    expect(readyProposal('מאיה', 2, [])).toContain('לא נמצאו תורים פנויים');
    expect(
      readyProposal('מאיה', 2, [
        {
          date: '2026-12-07',
          dayOfWeek: 'שני',
          availableSlots: ['10:00'],
          recommendedSlots: ['10:00'],
          summaryHebrew: '',
        },
      ]),
    ).toBe('מאיה פנוי: בשני (07.12) ב-10:00. איזו שעה נוחה לך?');
  });
});

describe('slotToRange', () => {
  it('ends the slot after its duration', () => {
    const { start, end } = slotToRange('2026-12-07', '14:30', 1.5);
    expect(end.getTime() - start.getTime()).toBe(90 * 60_000);
    expect(start.getHours()).toBe(14);
  });
});
