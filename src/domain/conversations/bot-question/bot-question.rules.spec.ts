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
  it('R12: a yes to a question with one choice is that choice', () => {
    const one = { kind: 'choose_artist' as const, target: null, options: [{ label: 'רואי', value: 's1' }], askedAt: '2026-12-14T10:00:00.000Z' };
    expect(quickAnswer(one, 'כן')).toEqual({ kind: 'option', value: 's1', index: 1 });
  });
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
    for (const yes of ['כן נכון', 'כן, מתאים', 'כן תודה', 'נכון, בבקשה']) expect(quickAnswer(cancel, yes), yes).toEqual({ kind: 'yes' });
    for (const other of ['מתאים', 'תודה', 'כן נכון אבל רק אחרי החג', 'כן וגם לשירן']) expect(quickAnswer(cancel, other), other).toBeNull();
    expect(quickAnswer(cancel, 'לא תודה')).toEqual({ kind: 'no' });
    expect(quickAnswer(cancel, 'כן אבל רק אם אפשר לקבוע מחדש')).toBeNull();
    expect(quickAnswer(cancel, '2')).toBeNull();
  });

  it('answers nothing when the bot asked nothing', () => {
    expect(quickAnswer(null, '2')).toBeNull();
  });
});

describe('quickAnswer in words', () => {
  const askedAt = '2026-12-14T10:00:00.000Z';
  const kind: BotQuestion = {
    kind: 'choose_kind',
    target: null,
    options: [
      { label: 'פגישת ייעוץ', value: 'consultation' },
      { label: 'ישר לקעקוע', value: 'session' },
    ],
    askedAt,
  };
  const artist: BotQuestion = {
    kind: 'choose_artist',
    target: null,
    options: [
      { label: 'רואי: https://instagram.com/roee', value: 's1' },
      { label: 'מאיה', value: 's2' },
      { label: 'לא משנה לי', value: 'any' },
    ],
    askedAt,
  };
  const slots: BotQuestion = {
    kind: 'choose_slot',
    target: null,
    options: ['12:00', '12:30'].map((t) => ({ label: `יום שלישי 22.12 ב־${t}`, value: t })),
    askedAt,
  };
  it('reads the choice the answer names', () => {
    expect(quickAnswer(kind, 'ישר לקעקוע')).toMatchObject({ value: 'session' });
    expect(quickAnswer(kind, 'ייעוץ')).toMatchObject({ value: 'consultation' });
    expect(quickAnswer(artist, 'רואי')).toMatchObject({ value: 's1' });
    expect(quickAnswer(artist, 'לא משנה לי')).toMatchObject({ value: 'any' });
    expect(quickAnswer(slots, '12:30')).toMatchObject({ value: '12:30' });
  });
  it('leaves short or unclear words to the interpreter', () => {
    expect(quickAnswer(artist, 'לא')).toBeNull();
    expect(quickAnswer(slots, 'יום שלישי')).toBeNull();
  });
});
