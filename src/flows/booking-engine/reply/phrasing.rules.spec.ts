import { describe, expect, it } from 'vitest';
import { buildPhraserInput, formatWorkHours, mergeWorkHours } from './phrasing.rules.js';

describe('mergeWorkHours', () => {
  it('spans each day from the earliest artist start to the latest end', () => {
    const roee = [{ dayOfWeek: 0, startTime: '10:00', endTime: '18:00' }, { dayOfWeek: 5, startTime: '09:00', endTime: '14:00' }];
    const maya = [{ dayOfWeek: 0, startTime: '09:00', endTime: '16:00' }];
    expect(formatWorkHours(mergeWorkHours([roee, maya]))).toBe('ראשון 09:00-18:00; שישי 09:00-14:00');
  });
});

describe('the phraser input', () => {
  it('reads the conversation, the goals with their facts, and what the code adds', () => {
    const input = buildPhraserInput(
      [
        { kind: 'say', what: 'slot_taken', facts: ['המועד תפוס'] },
        { kind: 'fixed', text: 'יום רביעי 23.12 ב־12:00' },
      ],
      { customerName: 'דנה', gender: null, firstReply: false, history: [
        { from: 'customer', text: 'אפשר ביום שלישי?' },
        { from: 'bot', text: 'בטח, באיזו שעה?' },
      ] },
    );
    expect(input).toContain('לקוח: אפשר ביום שלישי?');
    expect(input).toContain('אתה: בטח, באיזו שעה?');
    expect(input).toContain('<facts>\nהמועד תפוס\n</facts>');
    expect(input).toContain('<appended>\nיום רביעי 23.12 ב־12:00\n</appended>');
    expect(input).toContain('לא ידוע אם אישה או גבר');
  });

  it('gives the choices the sentence must hold, a link as it is', () => {
    const include = { lines: ['מאיה: https://x.co/a?b=1&c=2'], days: [], must: [] };
    expect(buildPhraserInput([{ kind: 'say', what: 'list_artists', facts: [] }, { kind: 'include', text: 'x', include }], { customerName: null, gender: null, firstReply: false, history: [] })).toContain(
      '<include>\nמאיה: https://x.co/a?b=1&c=2\n</include>',
    );
  });

  it('shows the examples it was given before the conversation, and no block without any (BC-184)', () => {
    const base = { customerName: null, gender: null, firstReply: false, history: [{ from: 'customer' as const, text: 'היי' }] };
    const input = buildPhraserInput([{ kind: 'say', what: 'greeting', facts: [] }], { ...base, examples: ['<chat>\nאתה: היי\n</chat>'] });
    expect(input.startsWith('<examples>\n<chat>\nאתה: היי\n</chat>\n</examples>\n\n<conversation>')).toBe(true);
    expect(buildPhraserInput([{ kind: 'say', what: 'thanks', facts: [] }], { ...base, examples: [] })).not.toContain('<examples>');
  });

  it('addresses the customer by the gender they wrote in, never by the name', () => {
    expect(buildPhraserInput([{ kind: 'say', what: 'greeting', facts: [] }], { customerName: 'נועה', gender: 'female', firstReply: true, history: [] })).toContain('שם: נועה\nאישה\nזו התשובה הראשונה');
  });
});
