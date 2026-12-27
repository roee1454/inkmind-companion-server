import { describe, expect, it } from 'vitest';
import { checkLate, type LateOutput, type TimedLine } from './late.rules.js';

const at = (h: number, m: number) => new Date(2026, 11, 29, h, m);
const line = (from: TimedLine['from'], text: string, h: number, m: number): TimedLine => ({ from, text, at: at(h, m) });
const appointment = { startTime: at(14, 0), readUntil: null };

const delay = [line('customer', 'היי, תקוע בפקקים. אאחר ב20 דקות', 13, 20), line('bot', 'תודה שעדכנת, אומר למאיה', 13, 21), line('staff', 'אין בעיה מחכים לך', 13, 25)];
const agreed: LateOutput = { lateQuote: 'אאחר ב20 דקות', agreed: { time: '14:20', timeQuote: 'אאחר ב20 דקות', yesQuote: 'אין בעיה' } };

describe('checkLate (BC-187)', () => {
  it("a delay staff said yes to is the new start; staff's hour needs the customer's yes", () => {
    expect(checkLate(agreed, delay, appointment)).toEqual({ noticeAt: at(13, 20), newStart: at(14, 20) });
    const offered = [line('staff', 'תגיע ב־14:45', 13, 30), line('customer', 'סגור', 13, 31)];
    const raw = { lateQuote: null, agreed: { time: '14:45', timeQuote: 'תגיע ב14:45', yesQuote: 'סגור' } };
    expect(checkLate(raw, offered, appointment).newStart).toBeNull();
    expect(checkLate({ ...raw, agreed: { ...raw.agreed, timeQuote: 'תגיע ב־14:45' } }, offered, appointment)).toEqual({ noticeAt: null, newStart: at(14, 45) });
  });

  it("is no agreement from the bot's yes, one side alone, a yes before the hour, or words nobody wrote", () => {
    const none = (raw: Partial<NonNullable<LateOutput['agreed']>>, lines = delay) =>
      expect(checkLate({ lateQuote: null, agreed: { ...agreed.agreed!, ...raw } }, lines, appointment).newStart).toBeNull();
    none({ yesQuote: 'תודה שעדכנת' });
    none({ yesQuote: 'היי' });
    none({ yesQuote: 'סבבה' });
    none({ timeQuote: 'עוד שעה' });
    none({}, [delay[2]!, delay[0]!]);
  });

  it('an earlier hour, or the same one, moves nothing', () => {
    for (const time of ['13:30', '14:00']) expect(checkLate({ ...agreed, agreed: { ...agreed.agreed!, time } }, delay, appointment).newStart).toBeNull();
  });

  it('what was read before is not carried out again', () => {
    expect(checkLate(agreed, [...delay, line('customer', 'הגעתי', 14, 18)], { ...appointment, readUntil: at(13, 25) })).toEqual({ noticeAt: null, newStart: null });
    expect(checkLate(agreed, delay, { ...appointment, readUntil: at(13, 21) })).toEqual({ noticeAt: null, newStart: at(14, 20) });
  });
});
