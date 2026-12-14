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
  it('numbers the options as stored', () => {
    expect(
      renderOptions({ kind: 'choose_artist', target: null, options: [{ label: 'רואי', value: 's1' }, { label: 'מאיה', value: 's2' }], askedAt: '2026-12-14T10:00:00.000Z' }),
    ).toBe('1. רואי\n2. מאיה');
    expect(renderOptions(null)).toBeNull();
  });
});
