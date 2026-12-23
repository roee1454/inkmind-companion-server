import { describe, expect, it } from 'vitest';
import { appointmentVars, dayMonth, fillText, renderOptions, slotVars, timesSentence, withAddress, yourWords } from './text.rules.js';

describe('studio texts', () => {
  it('fills placeholders and drops unknown ones without braces', () => {
    expect(fillText('נתראה ביום {weekday} {date} בשעה {time}.', { weekday: 'שני', date: '22.12', time: '12:00' })).toBe('נתראה ביום שני 22.12 בשעה 12:00.');
    expect(fillText('שלום {name}, נתראה', {})).toBe('שלום, נתראה');
  });
  it('BC-164: says the studio address with "התור נקבע", where the text asks for it or on its own last line', () => {
    const a = { kind: 'consultation' as const, start: new Date(2026, 11, 22, 12, 0), artistName: 'רואי', deposit: null };
    const said = (template: string, address: string | null) => fillText(withAddress(template, address), appointmentVars({ ...a, address }));
    expect(said('התור נקבע ליום {weekday}. נתראה!', 'הרצל 5, תל אביב')).toBe('התור נקבע ליום שלישי. נתראה!\n📍 הרצל 5, תל אביב');
    expect(said('התור נקבע. מחכה לך ב{address}, נתראה!', ' הרצל 5 ')).toBe('התור נקבע. מחכה לך בהרצל 5, נתראה!');
    expect(said('התור נקבע ליום {weekday}. נתראה!', null)).toBe('התור נקבע ליום שלישי. נתראה!');
    expect(said('התור נקבע. הכתובת: {address}', '  ')).toBe('התור נקבע. הכתובת:');
  });
  it('reads a slot in studio time', () => {
    expect(slotVars(new Date(2026, 11, 22, 9, 5))).toEqual({ weekday: 'שלישי', date: '22.12', time: '09:05' });
  });
  it('says the choices in a sentence, never as a numbered list', () => {
    const askedAt = '2026-12-14T10:00:00.000Z';
    expect(
      renderOptions({
        kind: 'choose_artist',
        target: null,
        options: [{ label: 'רואי', value: 's1' }, { label: 'מאיה', value: 's2' }, { label: 'לא משנה לי', value: 'any' }],
        askedAt,
      }),
    ).toBe('המקעקעים בסטודיו: רואי או מאיה. ואם לא משנה לך, אקבע אצל מי שפנוי.');
    const slots = ['יום שלישי 22.12 ב־12:00', 'יום שלישי 22.12 ב־12:30', 'יום שלישי 22.12 ב־13:00'].map((label) => ({ label, value: label }));
    expect(renderOptions({ kind: 'choose_slot', target: null, options: slots, askedAt })).toBe('יש מקום ביום שלישי 22.12 בין 12:00 ל־13:00');
    expect(renderOptions({ kind: 'choose_kind', target: null, options: [{ label: 'פגישת ייעוץ', value: 'consultation' }], askedAt })).toBeNull();
    expect(renderOptions(null)).toBeNull();
  });

  it('says times half an hour apart as a stretch, and others one by one', () => {
    expect(timesSentence(['10:00', '10:30', '11:00', '11:30', '12:00', '16:00'])).toBe('בין 10:00 ל־12:00 או ב־16:00');
    expect(timesSentence(['10:00', '10:30', '14:00'])).toBe('ב־10:00, ב־10:30 או ב־14:00');
  });
});

describe('dayMonth (B-42)', () => {
  it('adds the year only when it is not this year', () => {
    const now = new Date(2026, 11, 20);
    expect(dayMonth(new Date(2026, 11, 28), now)).toBe('28.12');
    expect(dayMonth(new Date(2027, 0, 12), now)).toBe('12.1.2027');
  });
});

describe('B-28: the person booked for, said back', () => {
  it('"my" becomes "your"; a name stays as it is', () => {
    expect(yourWords('הבן שלי')).toBe('הבן שלך');
    expect(yourWords('החברה שלי.')).toBe('החברה שלך.');
    expect(yourWords('נועה')).toBe('נועה');
    expect(yourWords('שלישי')).toBe('שלישי');
  });
});
