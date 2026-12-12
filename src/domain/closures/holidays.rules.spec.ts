import type { HebcalHoliday } from '../../integrations/hebcal/hebcal.parse.js';
import {
  closingDays,
  holidayEntries,
  holidayKeyOnDate,
  upcomingClosingDays,
} from './holidays.rules.js';

const day = (
  key: string,
  date: string,
  extra: Partial<HebcalHoliday> = {},
): HebcalHoliday => ({
  title: key,
  date,
  hebrew: key,
  key,
  holidayTitle: key,
  name: key.toUpperCase(),
  isErev: false,
  isMinor: false,
  ...extra,
});

const PESACH_2027 = [
  day('pesach', '2027-04-21', { isErev: true }),
  ...['22', '23', '24', '25', '26', '27', '28', '29'].map((d) =>
    day('pesach', `2027-04-${d}`),
  ),
];
const PESACH_2028 = [
  day('pesach', '2028-04-10', { isErev: true }),
  day('pesach', '2028-04-11'),
];

describe('closingDays', () => {
  it('leaves out the evening before the holiday and sorts by date', () => {
    expect(
      closingDays([
        day('pesach', '2027-04-23'),
        ...PESACH_2027.slice(0, 2),
      ]).map((d) => d.date),
    ).toEqual(['2027-04-22', '2027-04-23']);
  });
});

describe('holidayEntries', () => {
  const kippur = [
    day('yom-kippur', '2027-10-11'),
    day('yom-kippur', '2028-09-30'),
  ];

  it('lists each holiday once, soonest first, with the days its next occurrence closes', () => {
    const entries = holidayEntries(
      [...kippur, ...PESACH_2028, ...PESACH_2027],
      '2027-01-01',
      new Set(['pesach']),
      false,
    );
    expect(entries.map((e) => [e.key, e.date, e.days, e.closed])).toEqual([
      ['pesach', '2027-04-22', 8, true],
      ['yom-kippur', '2027-10-11', 1, false],
    ]);
  });

  it('moves a holiday to its next year once this year is behind it', () => {
    const [pesach] = holidayEntries(
      [...PESACH_2027, ...PESACH_2028],
      '2027-06-01',
      new Set(),
      false,
    );
    expect([pesach!.date, pesach!.days]).toEqual(['2028-04-11', 1]);
  });

  it('drops a holiday with nothing left in the window', () => {
    expect(holidayEntries(PESACH_2027, '2030-01-01', new Set(), false)).toEqual(
      [],
    );
  });

  it('shows minor holidays only when asked, or when the studio is closed for one so it can be taken back', () => {
    const tuBishvat = [day('tu-bishvat', '2027-01-23', { isMinor: true })];
    expect(holidayEntries(tuBishvat, '2027-01-01', new Set(), false)).toEqual(
      [],
    );
    expect(
      holidayEntries(tuBishvat, '2027-01-01', new Set(), true),
    ).toHaveLength(1);
    expect(
      holidayEntries(tuBishvat, '2027-01-01', new Set(['tu-bishvat']), false),
    ).toHaveLength(1);
  });

  it('counts only days in a row, across a year end', () => {
    const [chanukah] = holidayEntries(
      [
        day('chanukah', '2027-12-30'),
        day('chanukah', '2027-12-31'),
        day('chanukah', '2028-01-01'),
        day('chanukah', '2028-12-20'),
      ],
      '2027-12-01',
      new Set(),
      false,
    );
    expect(chanukah!.days).toBe(3);
  });
});

describe('upcomingClosingDays', () => {
  it('is one holiday, not behind today, without its evening', () => {
    expect(
      upcomingClosingDays(
        [...PESACH_2027, ...PESACH_2028, day('purim', '2027-03-23')],
        'pesach',
        '2027-04-25',
      ).map((d) => d.date),
    ).toEqual([
      '2027-04-25',
      '2027-04-26',
      '2027-04-27',
      '2027-04-28',
      '2027-04-29',
      '2028-04-11',
    ]);
  });
});

describe('holidayKeyOnDate', () => {
  it('finds the holiday of a date, or nothing', () => {
    expect(holidayKeyOnDate(PESACH_2027, '2027-04-22')).toBe('pesach');
    expect(holidayKeyOnDate(PESACH_2027, '2027-05-22')).toBeUndefined();
  });
});
