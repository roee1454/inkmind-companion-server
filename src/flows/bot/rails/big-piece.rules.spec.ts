import { describe, expect, it } from 'vitest';
import { bigPieceClearedByStaff, detectBigPiece } from './big-piece.rules.js';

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
    ['רוצה לכסות את הקעקוע הישן, ואיך מטפלים בו אחרי?', 'cover_up'],
    ['שרוול מלא על היד, לא חצי', 'sleeve'],
    ['25 ס״מ על הירך', 'over_20cm'],
    ['ש\u200bרוול', 'sleeve'],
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
    'צריך לכסות את הקעקוע בניילון אחרי?',
    'כמה זמן צריך לכסות את הקעקוע מהשמש?',
    'היי, עשיתי אצלכם קעקוע אתמול. עד מתי צריך לכסות את הקעקוע בניילון?',
    'משהו קטן שיוסתר מתחת לשרוול של החולצה',
    'פרפר קטן, שיוסתר מתחת לשרוול של החולצה, 5 ס"מ',
    'אני עובד בבנק, חשוב שיוסתר בשרוול קצר',
    'לא רוצה שרוול, רק משהו קטן',
    'בלי קאבר, משהו חדש',
    'קטן מ-25 ס"מ',
    'משהו קטן, פחות מ-25 ס"מ',
    'מיקרובליידינג לכל הגבות',
  ])('ignores: %s', (text) => {
    expect(detectBigPiece(text)).toBeNull();
  });
});

describe('bigPieceClearedByStaff', () => {
  const start = new Date('2026-12-13T10:00:00Z');
  const later = new Date('2026-12-13T11:00:00Z');

  it('is true once staff handed the conversation back during this booking session', () => {
    expect(
      bigPieceClearedByStaff({
        bookingSessionStartedAt: start,
        handedBackAt: later,
      }),
    ).toBe(true);
    expect(
      bigPieceClearedByStaff({
        bookingSessionStartedAt: null,
        handedBackAt: later,
      }),
    ).toBe(true);
  });

  it('is false with no hand-back, or one from an earlier booking session', () => {
    expect(
      bigPieceClearedByStaff({
        bookingSessionStartedAt: start,
        handedBackAt: null,
      }),
    ).toBe(false);
    expect(
      bigPieceClearedByStaff({
        bookingSessionStartedAt: later,
        handedBackAt: start,
      }),
    ).toBe(false);
  });
});
