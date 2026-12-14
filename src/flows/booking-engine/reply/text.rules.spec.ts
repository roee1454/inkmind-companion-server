import { describe, expect, it } from 'vitest';
import { fillText, renderOptions, slotVars } from './text.rules.js';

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
    expect(renderOptions({ kind: 'choose_slot', target: null, options: slots, askedAt })).toBe('פנוי יום שלישי 22.12 ב־12:00, 12:30 או 13:00');
    expect(renderOptions({ kind: 'choose_kind', target: null, options: [{ label: 'פגישת ייעוץ', value: 'consultation' }], askedAt })).toBeNull();
    expect(renderOptions(null)).toBeNull();
  });
});
