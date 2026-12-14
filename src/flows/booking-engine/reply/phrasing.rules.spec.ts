import { describe, expect, it } from 'vitest';
import { buildPhraserInput, formatWorkHours, mergeWorkHours, phrasedReply } from './phrasing.rules.js';

describe('mergeWorkHours', () => {
  it('spans each day from the earliest artist start to the latest end', () => {
    const roee = [{ dayOfWeek: 0, startTime: '10:00', endTime: '18:00' }, { dayOfWeek: 5, startTime: '09:00', endTime: '14:00' }];
    const maya = [{ dayOfWeek: 0, startTime: '09:00', endTime: '16:00' }];
    expect(formatWorkHours(mergeWorkHours([roee, maya]))).toBe('ראשון 09:00-18:00; שישי 09:00-14:00');
  });
});

describe('the phraser answers the person (BC-053)', () => {
  it('reads the conversation and takes only the last <reply>', () => {
    const input = buildPhraserInput([{ kind: 'say', what: 'ask_again', facts: [] }], 'דנה', false, null, [
      { from: 'customer', text: 'אפשר ביום שלישי?' },
      { from: 'bot', text: 'בטח, באיזו שעה?' },
      { from: 'customer', text: 'אחרי העבודה' },
    ]);
    expect(input).toContain('לקוח: אחרי העבודה');
    expect(input).toContain('אתה: בטח, באיזו שעה?');
    expect(phrasedReply('<reply>טיוטה</reply> note <reply>סבבה, בסביבות שש?</reply>')).toBe('סבבה, בסביבות שש?');
    expect(phrasedReply('סבבה, מתי?')).toBe('סבבה, מתי?');
  });
});
