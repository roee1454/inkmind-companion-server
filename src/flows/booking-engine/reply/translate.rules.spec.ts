import { describe, expect, it } from 'vitest';
import { lostInTranslation } from './translate.rules.js';

describe('lostInTranslation (B-58)', () => {
  it('passes an English reply that kept the dates, hours, prices and links', () => {
    const he = 'שמרתי לך את יום שלישי 25.12 ב־14:00 אצל רואי. המקדמה היא 200 ₪: https://pay.example/x?id=7';
    const en = 'I saved Tuesday 25.12 at 14:00 with Roee for you. The deposit is 200 ₪: https://pay.example/x?id=7';
    expect(lostInTranslation(he, en)).toBeNull();
  });
  it('names a date written another way, or a changed link', () => {
    expect(lostInTranslation('יום שלישי 25.12 ב־14:00', 'Tuesday, December 25 at 2pm')).toBe('25.12');
    expect(lostInTranslation('הקישור: https://a.example/form?token=abc', 'The link: https://a.example/form')).toBe('https://a.example/form?token=abc');
  });
});
