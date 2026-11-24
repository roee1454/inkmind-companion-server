import {
  freeSlotsOfDay,
  readyToUseProposal,
  recommendedSlots,
  slotIsInPast,
  slotToRange,
} from './slots.rules.js';

describe('slotIsInPast', () => {
  const now = new Date(2026, 5, 10, 12, 0).getTime();

  it('is true for a slot at or before now, false after', () => {
    expect(slotIsInPast('2026-06-10', '12:00', now)).toBe(true);
    expect(slotIsInPast('2026-06-10', '11:30', now)).toBe(true);
    expect(slotIsInPast('2026-06-10', '12:30', now)).toBe(false);
    expect(slotIsInPast('2026-06-11', '09:00', now)).toBe(false);
  });
});

describe('slotToRange', () => {
  it('ends after the duration in hours', () => {
    const { start, end } = slotToRange('2026-06-10', '14:30', 1.5);
    expect(start).toEqual(new Date(2026, 5, 10, 14, 30));
    expect(end).toEqual(new Date(2026, 5, 10, 16, 0));
  });
});

describe('recommendedSlots', () => {
  it('spreads three picks over a wide day instead of the first morning hours', () => {
    const day = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'];
    expect(recommendedSlots(day, 120)).toEqual(['10:00', '12:00', '14:00']);
  });

  it('keeps an hour between picks on a short span', () => {
    expect(recommendedSlots(['10:00', '10:30', '11:00', '11:30'], 60)).toEqual([
      '10:00',
      '10:30',
      '11:00',
    ]);
  });

  it('returns the one slot of a one-slot day', () => {
    expect(recommendedSlots(['16:00'], 60)).toEqual(['16:00']);
  });
});

describe('freeSlotsOfDay', () => {
  const windows = [{ start: 600, end: 840 }];

  it('offers the fitting start times around what is busy', () => {
    expect(
      freeSlotsOfDay({
        dayWindows: windows,
        busyIntervals: [{ start: 660, end: 720 }],
        durationMins: 60,
        stepMinutes: 60,
        afterMinute: null,
      }),
    ).toEqual(['10:00', '12:00', '13:00']);
  });

  it("drops today's hours up to the cut-off", () => {
    expect(
      freeSlotsOfDay({
        dayWindows: windows,
        busyIntervals: [],
        durationMins: 60,
        stepMinutes: 60,
        afterMinute: 690,
      }),
    ).toEqual(['12:00', '13:00']);
  });
});

describe('readyToUseProposal', () => {
  it('says so when no day is free', () => {
    expect(readyToUseProposal([], 'דור', 2)).toBe(
      'לא נמצאו תורים פנויים של 2 שעות בטווח התאריכים שנבדק.',
    );
  });

  it('names an entirely free day with its working hours', () => {
    expect(
      readyToUseProposal(
        [
          {
            date: '2026-06-14',
            dayOfWeek: 'ראשון',
            availableSlots: ['10:00'],
            recommendedSlots: ['10:00'],
            summaryHebrew: '',
            isEntireDayFree: true,
            workingHoursRange: '10:00-18:00',
          },
        ],
        'דור',
        2,
      ),
    ).toBe(
      'דור פנוי: בראשון (14.06) פנוי כל היום מ-10:00 עד 18:00. איזו שעה נוחה לך?',
    );
  });
});
