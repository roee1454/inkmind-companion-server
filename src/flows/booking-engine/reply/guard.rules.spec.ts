import { describe, expect, it } from 'vitest';
import { guardPhrasing, keepStudioEmoji } from './guard.rules.js';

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
