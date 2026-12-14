import { describe, expect, it } from 'vitest';
import { guardPhrasing, keepStudioEmoji, tidyPhrasing } from './guard.rules.js';

describe('guardPhrasing (X7)', () => {
  it('lets through numbers that are in the facts', () => {
    expect(guardPhrasing('רואי עובד ראשון עד חמישי 10:00–19:00', ['ימים ושעות: ראשון–חמישי 10:00–19:00'])).toEqual({ ok: true });
    expect(guardPhrasing('איזה מועד מתאים לך?', [])).toEqual({ ok: true });
  });
  it('blocks a date, an hour or a price the model made up', () => {
    expect(guardPhrasing('יש מקום ב־12.1', [])).toEqual({ ok: false, reason: 'number', found: '12.1' });
    expect(guardPhrasing('בשעה 15:00 פנוי', ['10:00'])).toMatchObject({ ok: false, found: '15:00' });
    expect(guardPhrasing('זה יעלה בערך מאות שקלים', [])).toMatchObject({ ok: false, reason: 'money' });
  });
});

describe('keepStudioEmoji', () => {
  it('keeps ✨ 🖤 📍 and drops every other emoji', () => {
    expect(keepStudioEmoji('איזה כיף 🎉 נתראה ✨')).toBe('איזה כיף נתראה ✨');
    expect(keepStudioEmoji('תודה 🙏🏽')).toBe('תודה');
    expect(keepStudioEmoji('📍 שוהם מרקט 🖤')).toBe('📍 שוהם מרקט 🖤');
  });
});

describe('tidyPhrasing', () => {
  it('fixes made-up words and slips out of the one voice', () => {
    expect(tidyPhrasing('הקעקועאי עובד בימי ראשון', false)).toBe('המקעקע עובד בימי ראשון');
    expect(tidyPhrasing('אנחנו עובדים ראשון עד חמישי', false)).toBe('הסטודיו עובד ראשון עד חמישי');
    expect(tidyPhrasing('אני בודקת ונחזור אליך בהקדם', false)).toBe('אני בודק ואחזור אליך בהקדם');
  });
  it('keeps no emoji, but one after the greeting of the first reply', () => {
    expect(tidyPhrasing('בודק עם הסטודיו ✨', false)).toBe('בודק עם הסטודיו');
    expect(tidyPhrasing('היי דנה ✨ איך אפשר לעזור? 🖤', true)).toBe('היי דנה ✨ איך אפשר לעזור?');
  });
  it('keeps punctuation light', () => {
    expect(tidyPhrasing('איזה כיף!! נתראה!', false)).toBe('איזה כיף! נתראה.');
    expect(tidyPhrasing('רגע... אני בודק — ואעדכן; תודה...', false)).toBe('רגע, אני בודק, ואעדכן, תודה.');
    expect(tidyPhrasing('מתאים לך??', false)).toBe('מתאים לך?');
  });
  it('leaves hour ranges alone', () => {
    expect(tidyPhrasing('ראשון–חמישי 10:00–19:00', false)).toBe('ראשון–חמישי 10:00–19:00');
  });
});
