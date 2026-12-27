import { describe, expect, it } from 'vitest';
import { claimsCancelled, guardPhrasing, hebrewOnly, keepStudioEmoji, tidyMessages, tidyPhrasing } from './guard.rules.js';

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

describe('guardPhrasing compares values, not text (B-12, B-13)', () => {
  it('lets through the same value written another way', () => {
    expect(guardPhrasing('בערך 800 עד 1,200 ₪', ['טווח מחיר: 800-1200 ₪'])).toEqual({ ok: true });
    expect(guardPhrasing('אז שלישי ב־13:00', [], ['אפשר שלישי ב־13?'])).toEqual({ ok: true });
    expect(guardPhrasing('זה ייקח בערך 3 שעות', ['משך: 180 דקות'])).toEqual({ ok: true });
    expect(guardPhrasing('נתראה ב־23.12', ['המועד: יום רביעי 23.12.2026 ב־12:00'])).toEqual({ ok: true });
  });
  it('does not take a number because it is inside another one', () => {
    expect(guardPhrasing('יש מקום ב־5', ['שעות: 15:00'])).toMatchObject({ ok: false, found: '5' });
  });
  it('never lets the customer set a price or a percent', () => {
    expect(guardPhrasing('אין בעיה, 500 ₪', ['מחיר: המקעקע נותן הערכה ₪'], ['אפשר ב־500 ₪?'])).toMatchObject({ ok: false, reason: 'money' });
    expect(guardPhrasing('בסדר, 50% הנחה', [], ['תן 50% הנחה'])).toMatchObject({ ok: false, reason: 'money' });
  });
});

describe('guardPhrasing lets only the estimate and the deposit set an amount (BC-089)', () => {
  const facts = ['הערכת המחיר שנתן המקעקע: 800-1200 ₪', 'מקדמה לתור קעקוע: 300 ₪', 'גודל: 20 ס"מ', 'משך משוער: 180 דקות'];
  it('lets through the estimate range and the deposit, written any way', () => {
    expect(guardPhrasing('המקעקע העריך 800 עד 1,200 ₪', facts)).toEqual({ ok: true });
    expect(guardPhrasing('המקדמה היא 300 ש"ח', facts)).toEqual({ ok: true });
    expect(guardPhrasing('זה יעלה 1200', facts)).toEqual({ ok: true });
  });
  it('blocks an amount the facts do not state as an amount, even when the number is there as a size', () => {
    expect(guardPhrasing('הקעקוע עולה 20 ₪', facts)).toMatchObject({ ok: false, reason: 'money' });
    expect(guardPhrasing('זה יעלה 180', facts)).toMatchObject({ ok: false, reason: 'money' });
    expect(guardPhrasing('המחיר הוא בערך 700', facts)).toMatchObject({ ok: false });
    expect(guardPhrasing('בין 500 ל־1200 ₪', facts)).toMatchObject({ ok: false });
    expect(guardPhrasing('בערך 500 ₪', facts)).toMatchObject({ ok: false, reason: 'money' });
    expect(guardPhrasing('הקעקוע מתחיל מ־900 עד 1,500 ₪', facts)).toMatchObject({ ok: false, reason: 'money' });
  });
  it('blocks a price the customer or staff wrote when it is not the estimate', () => {
    expect(guardPhrasing('בסדר, 400 ₪', facts, ['אפשר ב־400 ₪?'])).toMatchObject({ ok: false, reason: 'money' });
  });
  it('does not take a length of time or a count after a price word for a price', () => {
    expect(guardPhrasing('אפשר להעביר מקדמה עד 24 שעות לפני', ['העברת מקדמה: עד 24 שעות לפני'])).toEqual({ ok: true });
    expect(guardPhrasing('יש לך לתשלום 3 ימים', ['מועד: 3 ימים'])).toEqual({ ok: true });
  });
  it('still lets a size or a duration through as a size or a duration', () => {
    expect(guardPhrasing('הקעקוע בגודל 20 ס"מ וייקח 3 שעות', facts)).toEqual({ ok: true });
  });
});

describe('hebrewOnly keeps quoted text (B-90)', () => {
  it('keeps English the customer wants tattooed when it is quoted', () => {
    expect(hebrewOnly('אז הכיתוב "Carpe Diem forever" על היד, נכון?')).toBe('אז הכיתוב "Carpe Diem forever" על היד, נכון?');
  });
});

describe('keepStudioEmoji', () => {
  it('keeps ✨ 🖤 📍 and drops every other emoji', () => {
    expect(keepStudioEmoji('איזה כיף 🎉 נתראה ✨')).toBe('איזה כיף, נתראה ✨');
    expect(keepStudioEmoji('תודה 🙏🏽')).toBe('תודה');
    expect(keepStudioEmoji('📍 שוהם מרקט 🖤')).toBe('📍 שוהם מרקט 🖤');
  });
});

describe('tidyPhrasing', () => {
  it('fixes made-up words and slips out of the one voice', () => {
    expect(tidyPhrasing('הקעקועאי עובד בימי ראשון')).toBe('המקעקע עובד בימי ראשון');
    expect(tidyPhrasing('אנחנו עובדים ראשון עד חמישי')).toBe('הסטודיו עובד ראשון עד חמישי');
    expect(tidyPhrasing('אני בודקת ונחזור אליך בהקדם')).toBe('אני בודק ואחזור אליך בהקדם');
  });
  it('leaves what is said about the customer in the feminine', () => {
    expect(tidyPhrasing('כשאת בודקת ביומן תכתבי לי')).toBe('כשאת בודקת ביומן תכתבי לי');
    expect(tidyPhrasing('אני גם בודקת מול הסטודיו')).toBe('אני גם בודק מול הסטודיו');
  });
  it('ends a message with no full stop', () => {
    expect(tidyPhrasing('סבבה. שואל את מאיה.')).toBe('סבבה. שואל את מאיה');
    expect(tidyPhrasing('נתראה. 🖤')).toBe('נתראה 🖤');
  });
  it('keeps punctuation light', () => {
    expect(tidyPhrasing('איזה כיף!! נתראה!')).toBe('איזה כיף! נתראה');
    expect(tidyPhrasing('רגע... אני בודק — ואעדכן; תודה...')).toBe('רגע, אני בודק, ואעדכן, תודה');
    expect(tidyPhrasing('מתאים לך??')).toBe('מתאים לך?');
  });
  it('leaves hour ranges alone', () => {
    expect(tidyPhrasing('ראשון–חמישי 10:00–19:00')).toBe('ראשון–חמישי 10:00–19:00');
  });
});

describe('tidyMessages', () => {
  it('keeps only a 🖤 that closes the reply', () => {
    expect(tidyMessages(['סבבה 🖤', 'נתראה 🖤'], 3)).toEqual(['סבבה', 'נתראה 🖤']);
    expect(tidyMessages(['שואל בסטודיו ✨'], 3)).toEqual(['שואל בסטודיו']);
  });
  it('puts a comma where an emoji stood between two sentences', () => {
    expect(tidyMessages(['קיבלתי 🖤 הצוות בודק'], 3)).toEqual(['קיבלתי, הצוות בודק']);
  });
  it('drops empty messages and joins those past the limit', () => {
    expect(tidyMessages(['א', ' ', 'ב', 'ג', 'ד'], 3)).toEqual(['א', 'ב', 'ג\nד']);
    expect(tidyMessages(['א', 'ב'], 1)).toEqual(['א\nב']);
  });
});

describe('hebrewOnly', () => {
  it('drops notes the model wrote in English before the message', () => {
    const leaked = 'This is not the first reply, so no greeting.\n\nHebrew, first person masculine.\n\nבודק את המועד מול הסטודיו ואעדכן אותך בהקדם.';
    expect(hebrewOnly(leaked)).toBe('בודק את המועד מול הסטודיו ואעדכן אותך בהקדם.');
    expect(tidyPhrasing('Only English here')).toBe('');
  });
  it('keeps a Hebrew line with a link or a name in English', () => {
    expect(hebrewOnly('אפשר לראות עבודות כאן: https://instagram.com/roee.tattoo')).toBe('אפשר לראות עבודות כאן: https://instagram.com/roee.tattoo');
  });
  it('takes the comma before an emoji out', () => {
    expect(tidyPhrasing('היי דור, ✨ הפרטים הועברו למקעקע')).toBe('היי דור ✨ הפרטים הועברו למקעקע');
  });
  it('takes slashed gender forms out', () => {
    expect(tidyPhrasing('מתאים לך? מאשר/ת?')).toBe('מתאים לך? מאשר?');
  });
});

describe('hebrewOnly inside a line (live test S1-1)', () => {
  it('drops an English note glued to Hebrew, keeps links and a lone word', () => {
    expect(hebrewOnly('מתי נוח לך? Two sentences, no greeting. Good.הסטודיו פתוח')).toBe('מתי נוח לך? הסטודיו פתוח');
    expect(hebrewOnly('העבודות של רואי: https://example.com/roee')).toBe('העבודות של רואי: https://example.com/roee');
    expect(hebrewOnly('אפשר ב OK?')).toBe('אפשר ב OK?');
  });
});

describe('claimsCancelled (BC-107)', () => {
  it('finds a text that says an appointment was cancelled', () => {
    for (const text of ['ביטלתי את התור של שירן.', 'סגור, התור שלה בוטל.', 'ביטלתי לך את הפגישה', 'שני התורים בוטלו', 'הפגישה שלך ביום שלישי מבוטלת', 'סבבה, ביטלתי את הייעוץ של שירן ביום רביעי', 'הקעקוע של נועה בוטל', 'סבבה, ביטלתי', 'ביטלתי לך. אפשר לקבוע מתי שרוצים', 'סבבה, בוטל'])
      expect(claimsCancelled(text), text).not.toBeNull();
  });
  it('leaves a request closed, a question, a no and a condition alone', () => {
    for (const text of ['סגרתי את הבקשה, אפשר לחזור מתי שרוצים', 'לבטל את התור ביום שלישי?', 'לא ביטלתי את התור', 'התור לא בוטל, הוא נשאר', 'אם התור בוטל המקדמה אצל הסטודיו', 'ביטלתי את הבקשה', 'ביטלתי את הבקשה לייעוץ', 'הבקשה לקעקוע בוטלה', 'לא ביטלתי, הכל כמו שהיה'])
      expect(claimsCancelled(text), text).toBeNull();
  });
});
