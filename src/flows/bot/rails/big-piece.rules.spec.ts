import { describe, expect, it } from 'vitest';
import { detectBigPiece } from './big-piece.rules.js';

describe('detectBigPiece', () => {
  it.each([
    ['רוצה קאבר על קעקוע ישן', 'cover_up'],
    ['אני רוצה לכסות את הקעקוע שיש לי על היד', 'cover_up'],
    ['looking for a cover up', 'cover_up'],
    ['בא לי גב מלא של דרקון', 'full_back'],
    ['חצי גב', 'full_back'],
    ['רוצה שרוול', 'sleeve'],
    ['חצי שרוול על היד', 'sleeve'],
    ['חזה מלא', 'full_chest'],
    ['בגודל 30 ס"מ על הירך', 'over_20cm'],
    ['בערך 25 סמ', 'over_20cm'],
    ['10-30 cm', 'over_20cm'],
  ])('%s -> %s', (text, kind) => {
    expect(detectBigPiece(text)).toBe(kind);
  });

  it.each([
    'קעקוע קטן על האמה בערך 5 ס"מ',
    'בגודל 20 ס"מ',
    'אני גבוה 180 ס"מ ורוצה פרח',
    'כואב לי הגב אבל רוצה קעקוע על הכתף',
    'מה השעות שלכם',
    'יש לי כבר קעקוע ואני רוצה עוד אחד ליד',
  ])('ignores: %s', (text) => {
    expect(detectBigPiece(text)).toBeNull();
  });
});
