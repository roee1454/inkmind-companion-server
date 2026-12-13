import { describe, expect, it } from 'vitest';
import { detectMedicalRisk } from './safety.rules.js';

describe('detectMedicalRisk', () => {
  it.each([
    'הקעקוע שעשיתי אצלכם לפני שבוע אדום ונפוח ויוצאת ממנו מוגלה, מה לעשות??',
    'נראה לי שיש זיהום',
    'my tattoo is swollen and I have a fever',
    'There is pus coming out',
    'הקעקוע מודלק ומגרד',
    'נראה לי שהקעקוע נדלק',
    'הקעקוע ממש אדום וחם',
    'התנפח לי כל האזור',
    'הקעקוע התנפחה מאתמול',
    'יוצא ממנו נוזל מוגלתי',
    'יוצא ממנו נוזל צהוב',
    'יש לי 38.5 חום מאז אתמול',
    'יש לי חום 39',
    'קמתי עם שלפוחיות על הקעקוע',
    'the tattoo looks inflamed and is oozing',
    'נפ\u200bוח ויש מוג\u200dלה',
    'הקעקוע \u202bמודלק\u202c',
  ])('catches %s', (text) => {
    expect(detectMedicalRisk(text)).toBe(true);
  });

  it.each([
    'אני אלרגית ללטקס, אפשר לקבוע תור?',
    'אפשר לקבוע לשבוע הבא?',
    'I want a small rose on my forearm',
    'כמה עולה קעקוע חום-אדמה קטן',
    'נדלקתי על הסקיצה ששלחתם!',
    'רוצה עץ דובדבן בפריחה',
    'אפשר קעקוע בגוון חום של 2 ס"מ?',
    'מה עושים אם הקעקוע מגרד?',
  ])('leaves %s to the bot', (text) => {
    expect(detectMedicalRisk(text)).toBe(false);
  });
});
