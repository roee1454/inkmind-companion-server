import {
  formatDateOnly,
  matchClosureForDate,
  parseDateOnly,
} from './closures.rules.js';

describe('parseDateOnly', () => {
  it('accepts real dates, including a leap day', () => {
    expect(formatDateOnly(parseDateOnly('2028-02-29')!)).toBe('2028-02-29');
    expect(parseDateOnly('2027-12-31')?.toISOString()).toBe(
      '2027-12-31T00:00:00.000Z',
    );
  });

  it.each([
    '2027-02-29',
    '2027-02-30',
    '2027-13-01',
    '2027-00-10',
    '2027-6-1',
    '27-06-10',
    '2027-06-10T00:00:00Z',
    '',
    'x',
  ])('rejects %j', (value) => {
    expect(parseDateOnly(value)).toBeNull();
  });
});

describe('matchClosureForDate', () => {
  const closures = [
    { date: '2027-06-10', reason: 'חופשה', isRecurring: false },
    { date: '2027-01-05', reason: 'יום הולדת', isRecurring: true },
  ];

  it('matches a one-time closure on its exact date only', () => {
    expect(matchClosureForDate(closures, '2027-06-10')).toEqual({
      closed: true,
      reason: 'חופשה',
    });
    expect(matchClosureForDate(closures, '2028-06-10')).toEqual({
      closed: false,
      reason: null,
    });
  });

  it('matches a recurring closure on month and day in any year', () => {
    expect(matchClosureForDate(closures, '2035-01-05')).toEqual({
      closed: true,
      reason: 'יום הולדת',
    });
    expect(matchClosureForDate(closures, '2035-01-06')).toEqual({
      closed: false,
      reason: null,
    });
  });

  it('is open when there are no closures', () => {
    expect(matchClosureForDate([], '2027-06-10')).toEqual({
      closed: false,
      reason: null,
    });
  });
});
