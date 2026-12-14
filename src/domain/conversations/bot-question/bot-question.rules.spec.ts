import { describe, expect, it } from 'vitest';
import { type BotQuestion, quickAnswer, readBotQuestion } from './bot-question.rules.js';

const askedAt = '2026-12-14T10:00:00.000Z';
const slots: BotQuestion = {
  kind: 'choose_slot',
  target: { entity: 'booking_request', id: 'r1' },
  options: [
    { label: 'ראשון 21.12 ב־10:00', value: '2026-12-21T08:00:00.000Z' },
    { label: 'שני 22.12 ב־12:00', value: '2026-12-22T10:00:00.000Z' },
  ],
  askedAt,
};
const cancel: BotQuestion = { kind: 'confirm_cancel', target: { entity: 'appointment', id: 'a1' }, options: [], askedAt };

describe('readBotQuestion', () => {
  it('parses a stored question and turns anything else into no question', () => {
    expect(readBotQuestion(slots)).toEqual(slots);
    expect(readBotQuestion(null)).toBeNull();
    expect(readBotQuestion({ kind: 'nope' })).toBeNull();
  });
});

describe('quickAnswer', () => {
  it('reads a number or an ordinal against the numbered options', () => {
    expect(quickAnswer(slots, '2')).toEqual({ kind: 'option', value: slots.options[1]!.value, index: 2 });
    expect(quickAnswer(slots, 'אפשרות 1')).toMatchObject({ index: 1 });
    expect(quickAnswer(slots, 'השנייה')).toMatchObject({ index: 2 });
    expect(quickAnswer(slots, '1.')).toMatchObject({ index: 1 });
  });

  it('leaves out-of-range numbers and longer messages to the interpreter', () => {
    expect(quickAnswer(slots, '3')).toBeNull();
    expect(quickAnswer(slots, '2 אבל אפשר יותר מאוחר?')).toBeNull();
    expect(quickAnswer(slots, 'כן')).toBeNull();
  });

  it('reads a bare yes or no to a yes-or-no question', () => {
    expect(quickAnswer(cancel, 'כן')).toEqual({ kind: 'yes' });
    expect(quickAnswer(cancel, 'סבבה!')).toEqual({ kind: 'yes' });
    expect(quickAnswer(cancel, 'לא תודה')).toEqual({ kind: 'no' });
    expect(quickAnswer(cancel, 'כן אבל רק אם אפשר לקבוע מחדש')).toBeNull();
    expect(quickAnswer(cancel, '2')).toBeNull();
  });

  it('answers nothing when the bot asked nothing', () => {
    expect(quickAnswer(null, '2')).toBeNull();
  });
});
