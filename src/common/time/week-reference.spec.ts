import { studioWeekReference } from './week-reference.js';

describe('studioWeekReference', () => {
  it('names the studio day and the Sunday-to-Saturday weeks around it', () => {
    // Wednesday 2026-07-22, noon in Jerusalem.
    const ref = studioWeekReference(new Date('2026-07-22T09:00:00Z'));
    expect(ref).toEqual({
      today: '2026-07-22',
      weekday: 'רביעי',
      thisWeek: { from: '2026-07-19', to: '2026-07-25' },
      nextWeek: { from: '2026-07-26', to: '2026-08-01' },
    });
  });

  it('uses the studio day, not the UTC day, late in the evening', () => {
    // 22:30 UTC on Saturday is already Sunday 01:30 in Jerusalem (UTC+3).
    expect(studioWeekReference(new Date('2026-07-25T22:30:00Z')).today).toBe(
      '2026-07-26',
    );
  });
});
