import { describe, expect, it } from 'vitest';
import { guardPhrasing, hebrewOnly, keepStudioEmoji, tidyPhrasing } from './guard.rules.js';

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

describe('hebrewOnly', () => {
  it('drops notes the model wrote in English before the message', () => {
    const leaked = 'This is not the first reply, so no greeting.\n\nHebrew, first person masculine.\n\nבודק את המועד מול הסטודיו ואעדכן אותך בהקדם.';
    expect(hebrewOnly(leaked)).toBe('בודק את המועד מול הסטודיו ואעדכן אותך בהקדם.');
    expect(tidyPhrasing('Only English here', false)).toBe('');
  });
  it('keeps a Hebrew line with a link or a name in English', () => {
    expect(hebrewOnly('אפשר לראות עבודות כאן: https://instagram.com/roee.tattoo')).toBe('אפשר לראות עבודות כאן: https://instagram.com/roee.tattoo');
  });
  it('takes the comma before an emoji out', () => {
    expect(tidyPhrasing('היי דור, ✨ הפרטים הועברו למקעקע', true)).toBe('היי דור ✨ הפרטים הועברו למקעקע');
  });
  it('takes slashed gender forms out', () => {
    expect(tidyPhrasing('מתאים לך? מאשר/ת?', false)).toBe('מתאים לך? מאשר?');
  });
});

describe('hebrewOnly inside a line (live test S1-1)', () => {
  it('drops an English note glued to Hebrew, keeps links and a lone word', () => {
    expect(hebrewOnly('מתי נוח לך? Two sentences, no greeting. Good.הסטודיו פתוח')).toBe('מתי נוח לך? הסטודיו פתוח');
    expect(hebrewOnly('העבודות של רואי: https://example.com/roee')).toBe('העבודות של רואי: https://example.com/roee');
    expect(hebrewOnly('אפשר ב OK?')).toBe('אפשר ב OK?');
  });
});
