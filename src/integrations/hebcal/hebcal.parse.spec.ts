import { parseHebcalResponse, stripHebrewYearSuffix } from './hebcal.parse.js';

describe('stripHebrewYearSuffix', () => {
  it('removes the year Hebcal appends to Rosh Hashana only', () => {
    expect(stripHebrewYearSuffix('Rosh Hashana 5787')).toBe('Rosh Hashana');
    expect(stripHebrewYearSuffix('ראש השנה 5787')).toBe('ראש השנה');
    expect(stripHebrewYearSuffix('Yom Kippur')).toBe('Yom Kippur');
  });
});

describe('parseHebcalResponse', () => {
  it('keeps holidays, one entry per day, and drops other categories and postponed fasts', () => {
    const holidays = parseHebcalResponse({
      items: [
        {
          title: 'Pesach I',
          date: '2027-04-22',
          hebrew: 'פסח יום א׳',
          category: 'holiday',
        },
        {
          title: 'Pesach II',
          date: '2027-04-23',
          hebrew: 'פסח יום ב׳',
          category: 'holiday',
        },
        {
          title: 'Parashat Noach',
          date: '2027-10-30',
          hebrew: 'פרשת נח',
          category: 'parashat',
        },
        {
          title: 'Tzom Gedaliah',
          date: '2027-10-05',
          hebrew: 'צום גדליה (נדחה)',
          category: 'holiday',
        },
        {
          title: 'Rosh Hashana 5788',
          date: '2027-10-02',
          hebrew: 'ראש השנה 5788',
          category: 'holiday',
        },
      ],
    });
    expect(holidays.map((h) => h.title)).toEqual([
      'Pesach I',
      'Pesach II',
      'Rosh Hashana',
    ]);
    expect(holidays[2]).toEqual({
      title: 'Rosh Hashana',
      date: '2027-10-02',
      hebrew: 'ראש השנה',
    });
  });

  it('answers an empty list for an empty response', () => {
    expect(parseHebcalResponse({})).toEqual([]);
  });
});
