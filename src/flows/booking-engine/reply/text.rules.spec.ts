import { describe, expect, it } from 'vitest';
import { dayMonth, fillText, renderOptions, slotVars, timesSentence, yourWords, unknownArtistText } from './text.rules.js';

describe('studio texts', () => {
  it('fills placeholders and drops unknown ones without braces', () => {
    expect(fillText('נתראה ביום {weekday} {date} בשעה {time}.', { weekday: 'שני', date: '22.12', time: '12:00' })).toBe('נתראה ביום שני 22.12 בשעה 12:00.');
    expect(fillText('שלום {name}, נתראה', {})).toBe('שלום, נתראה');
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
    expect(renderOptions({ kind: 'choose_slot', target: null, options: slots, askedAt })).toBe('יש מקום ביום שלישי 22.12 בין השעות 12:00-13:00');
    expect(renderOptions({ kind: 'choose_kind', target: null, options: [{ label: 'פגישת ייעוץ', value: 'consultation' }], askedAt })).toBeNull();
    expect(renderOptions(null)).toBeNull();
  });

  it('says times half an hour apart as a stretch, and others one by one', () => {
    expect(timesSentence(['10:00', '10:30', '11:00', '11:30', '12:00', '16:00'])).toBe('בין השעות 10:00-12:00, בנוסף גם ב־16:00');
    expect(timesSentence(['09:00', '10:00', '10:30', '11:00', '13:00', '13:30', '14:00'])).toBe('בין השעות 10:00-11:00 ו־13:00-14:00, בנוסף גם ב־09:00');
    expect(timesSentence(['10:00', '10:30', '14:00'])).toBe('ב־10:00, ב־10:30 או ב־14:00');
  });
});

describe('unknownArtistText (BC-183)', () => {
  const q = (...labels: string[]) => ({ kind: 'choose_artist' as const, target: null, askedAt: 'x', options: [...labels.map((label) => ({ label, value: label })), { label: 'לא משנה לי', value: 'any' }] });
  it('names who the studio does not have, and lists who works there with their links', () => {
    expect(unknownArtistText('דניאל', q('רואי חיילי: https://x.co/roee', 'מאיה כהן'))).toBe('אין לנו דניאל בסטודיו, הנה המקעקעים שכרגע עובדים אצלנו:\nרואי חיילי: https://x.co/roee\nמאיה כהן');
    expect(unknownArtistText('בן-אל תבורי', q('רואי'))).toBe('אין לנו בן-אל תבורי בסטודיו, הנה מי שכרגע עובד אצלנו:\nרואי');
  });
  it('does not say back what is not a name', () => {
    for (const asked of [null, '', 'תתקשרו ל 0501234567', 'https://x.co', 'מישהו שיעשה לי הנחה גדולה'])
      expect(unknownArtistText(asked, q('רואי', 'מאיה'))).toMatch(/^אין לנו מקעקע בשם הזה בסטודיו, /u);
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
