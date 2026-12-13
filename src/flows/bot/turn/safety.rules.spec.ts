import { describe, expect, it } from 'vitest';
import { detectMedicalRisk } from './safety.rules.js';

describe('detectMedicalRisk', () => {
  it.each([
    'הקעקוע שעשיתי אצלכם לפני שבוע אדום ונפוח ויוצאת ממנו מוגלה, מה לעשות??',
    'נראה לי שיש זיהום',
    'my tattoo is swollen and I have a fever',
    'There is pus coming out',
  ])('catches %s', (text) => {
    expect(detectMedicalRisk(text)).toBe(true);
  });

  it.each([
    'אני אלרגית ללטקס, אפשר לקבוע תור?',
    'אפשר לקבוע לשבוע הבא?',
    'I want a small rose on my forearm',
    'כמה עולה קעקוע חום-אדמה קטן',
  ])('leaves %s to the bot', (text) => {
    expect(detectMedicalRisk(text)).toBe(false);
  });
});
