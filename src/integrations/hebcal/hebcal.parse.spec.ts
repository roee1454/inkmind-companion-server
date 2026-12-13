import {
  holidayKey,
  holidayNameEnglish,
  holidayNameHebrew,
  parseHebcalResponse,
  stripHebrewYearSuffix,
} from './hebcal.parse.js';

const link = (slug: string) => `https://hebcal.com/h/${slug}?i=on&us=js&um=api`;
const item = (
  title: string,
  hebrew: string,
  date: string,
  slug: string,
  subcat = 'major',
) => ({
  title,
  hebrew,
  date,
  category: 'holiday',
  subcat,
  link: link(slug),
});

describe('stripHebrewYearSuffix', () => {
  it('removes the year Hebcal appends to Rosh Hashana only', () => {
    expect(stripHebrewYearSuffix('Rosh Hashana 5787')).toBe('Rosh Hashana');
    expect(stripHebrewYearSuffix('ראש השנה 5787')).toBe('ראש השנה');
    expect(stripHebrewYearSuffix('Yom Kippur')).toBe('Yom Kippur');
  });
});

describe('holiday names', () => {
  it.each([
    ['פסח ג׳ (חוה״מ)', 'פסח'],
    ['ערב פסח', 'פסח'],
    ['סוכות ז׳ (הושענא רבה)', 'סוכות'],
    ['חנוכה: ג׳ נרות', 'חנוכה'],
    ['ראש השנה תשפ״ח', 'ראש השנה'],
    ['ראש השנה ב׳', 'ראש השנה'],
    ['ערב יום כיפור', 'יום כיפור'],
    ['שבועות א׳', 'שבועות'],
    ['(תשעה באב (נדחה', 'תשעה באב'],
    ['ט״ו בשבט', 'ט״ו בשבט'],
    ['שושן פורים קטן', 'שושן פורים קטן'],
  ])('names the whole holiday in Hebrew: %s -> %s', (day, name) => {
    expect(holidayNameHebrew(day)).toBe(name);
  });

  it.each([
    ["Pesach III (CH''M)", 'Pesach'],
    ['Erev Yom Kippur', 'Yom Kippur'],
    ['Sukkot VII (Hoshana Raba)', 'Sukkot'],
    ['Chanukah: 3 Candles', 'Chanukah'],
    ['Rosh Hashana II', 'Rosh Hashana'],
    ['Tish’a B’Av (observed)', 'Tish’a B’Av'],
    ['Tu BiShvat', 'Tu BiShvat'],
  ])('names the whole holiday in English: %s -> %s', (day, name) => {
    expect(holidayNameEnglish(day)).toBe(name);
  });
});

describe('holidayKey', () => {
  it('is the page slug without the year Hebcal puts on it', () => {
    expect(holidayKey(link('pesach-2027'), 'Pesach')).toBe('pesach');
    expect(holidayKey(link('yom-kippur-2030'), 'Yom Kippur')).toBe(
      'yom-kippur',
    );
    expect(holidayKey(link('tu-bishvat-2027'), 'x')).toBe('tu-bishvat');
  });

  it('falls back to the English name when there is no link', () => {
    expect(holidayKey(undefined, 'Tish’a B’Av')).toBe('tish-a-b-av');
  });
});

describe('parseHebcalResponse', () => {
  it('keeps holidays, one entry per day, with the holiday they belong to, and drops other categories', () => {
    const holidays = parseHebcalResponse({
      items: [
        item('Erev Pesach', 'ערב פסח', '2027-04-21', 'pesach-2027'),
        item('Pesach I', 'פסח א׳', '2027-04-22', 'pesach-2027'),
        item(
          "Pesach III (CH''M)",
          'פסח ג׳ (חוה״מ)',
          '2027-04-24',
          'pesach-2027',
        ),
        {
          title: 'Parashat Noach',
          date: '2027-10-30',
          hebrew: 'פרשת נח',
          category: 'parashat',
        },
        item(
          'Rosh Hashana 5788',
          'ראש השנה תשפ״ח',
          '2027-10-02',
          'rosh-hashana-2027',
        ),
        item(
          'Tu BiShvat',
          'ט״ו בשבט',
          '2027-01-23',
          'tu-bishvat-2027',
          'minor',
        ),
      ],
    });
    expect(holidays.map((h) => [h.key, h.name, h.isErev, h.isMinor])).toEqual([
      ['pesach', 'פסח', true, false],
      ['pesach', 'פסח', false, false],
      ['pesach', 'פסח', false, false],
      ['rosh-hashana', 'ראש השנה', false, false],
      ['tu-bishvat', 'ט״ו בשבט', false, true],
    ]);
    expect(holidays[3]).toMatchObject({
      title: 'Rosh Hashana',
      holidayTitle: 'Rosh Hashana',
      date: '2027-10-02',
    });
  });

  it('keeps the same key for a holiday across years, even where the page year differs from the date', () => {
    const [december, january] = parseHebcalResponse({
      items: [
        item(
          'Chanukah: 8 Candles',
          'חנוכה: ח׳ נרות',
          '2027-12-31',
          'chanukah-2027',
        ),
        item(
          'Chanukah: 8th Day',
          'חנוכה: יום ח׳',
          '2028-01-01',
          'chanukah-2027',
        ),
      ],
    });
    expect(january!.key).toBe(december!.key);
  });

  it('keeps the fast that moves off Shabbat: that entry is the day it is kept', () => {
    const [observed] = parseHebcalResponse({
      items: [
        item(
          'Tish’a B’Av (observed)',
          '(תשעה באב (נדחה',
          '2029-07-22',
          'tisha-bav-2029',
        ),
      ],
    });
    expect(observed).toMatchObject({
      key: 'tisha-bav',
      name: 'תשעה באב',
      hebrew: 'תשעה באב (נדחה)',
      date: '2029-07-22',
    });
  });

  it('answers an empty list for an empty response', () => {
    expect(parseHebcalResponse({})).toEqual([]);
  });
});
