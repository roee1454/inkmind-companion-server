import { describe, expect, it } from 'vitest';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { alreadyParkedFacts, asksTheMoveItself, parkable, parkedOf, priceAnswer, resumeFacts } from './parked.rules.js';
import type { ReplyInput } from './reply.rules.js';

const request: NonNullable<ReplyInput['request']> = {
  kind: 'session',
  artistName: 'רואי',
  proposedStart: new Date(2026, 11, 22, 12, 0),
  deposit: null,
  missing: [],
  artistHours: null,
  estimate: null,
  staffRejectionReason: null,
};
const question = (kind: BotQuestion['kind']): BotQuestion => ({ kind, target: { entity: 'booking_request', id: 'r1' }, options: [], askedAt: '2026-12-20T10:00:00.000Z' });

describe('resumeFacts', () => {
  it('goes back to the open question, with the slot when it waits for a yes', () => {
    expect(resumeFacts(question('choose_artist'), request)).toEqual(['השאלה הפתוחה: יש לך העדפה בין המקעקעים']);
    expect(resumeFacts(question('confirm_slot'), request)).toEqual(['השאלה הפתוחה: האם לאשר את המועד', expect.stringContaining('המועד: ')]);
  });

  it('without a question: what is missing, or what the booking waits for, never as a promise to check', () => {
    expect(resumeFacts(null, { ...request, state: 'collecting_details', missing: ['גודל', 'מיקום'] })).toEqual(['חסר: גודל, מיקום']);
    expect(resumeFacts(null, { ...request, state: 'collecting_details' })).toBeNull();
    expect(resumeFacts(null, { ...request, state: 'awaiting_estimate' })![0]).toContain('רואי');
    expect(resumeFacts(null, { ...request, state: 'awaiting_staff' })).toHaveLength(1);
    expect(resumeFacts(null, null)).toBeNull();
  });
});

describe('priceAnswer (BC-181)', () => {
  it('states the estimate when there is one, and otherwise asks for what an estimate needs', () => {
    expect(priceAnswer(null)).toContain('מה הרעיון?');
    expect(priceAnswer({ ...request, missing: ['תיאור', 'גודל משוער'] })).toContain('מה הרעיון?');
    expect(priceAnswer({ ...request, missing: ['גודל משוער'] })).toMatch(/חסר לי רק: גודל משוער$/u);
    expect(priceAnswer(request)).toMatch(/ובאיזה גודל\.$/u);
    expect(priceAnswer({ ...request, estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: null } as never })).toBe('ההערכה של המקעקע היא 800-1200 ₪');
  });
});

describe('parkedOf', () => {
  const ctx = { promisedWords: false, asked: [] as string[], park: true };

  it('keeps marked questions, at most two, and drops price and private data', () => {
    const marks = [
      { question: 'יש חניה?', topic: 'parking' as const },
      { question: 'כמה זה עולה?', topic: 'price' as const },
      { question: 'מה הכתובת של המקעקע בבית?', topic: 'private_data' as const },
    ];
    expect(parkedOf(marks, ctx)).toEqual([marks[0]]);
    expect(parkedOf([...marks, { question: 'א', topic: 'other' }, { question: 'ב', topic: 'other' }], ctx)).toHaveLength(2);
  });

  it('a dropped topic whose text still promised an answer is kept as other, so the promise is kept', () => {
    expect(parkedOf([{ question: 'כמה זה עולה?', topic: 'price' }], { ...ctx, promisedWords: true })).toEqual([{ question: 'כמה זה עולה?', topic: 'other' }]);
  });

  it('a promise with no mark parks what the customer asked; with nothing asked it parks nothing', () => {
    expect(parkedOf([], { ...ctx, promisedWords: true, asked: ['אפשר עם כלב?'] })).toEqual([{ question: 'אפשר עם כלב?', topic: 'other' }]);
    expect(parkedOf([], { ...ctx, promisedWords: true })).toEqual([]);
    expect(parkedOf([], { ...ctx, promisedWords: true, park: false })).toEqual([{ question: 'שאלה של הלקוח', topic: 'other' }]);
  });
});

describe('parkable and alreadyParkedFacts', () => {
  it('saves only topics that are parked', () => {
    expect(parkable([{ question: ' יש חניה? ', topic: 'parking' }, { question: 'אני בהריון', topic: 'health' }])).toEqual([{ question: 'יש חניה?', topic: 'parking' }]);
  });

  it('tells the phraser what is already with the team', () => {
    expect(alreadyParkedFacts([{ question: 'יש חניה?' }])).toEqual(['כבר העברת לצוות ועוד אין תשובה: יש חניה?']);
  });
});

describe('asksTheMoveItself (BC-106)', () => {
  it('is the move or cancel asked as a question, not a question about it', () => {
    for (const q of ['אפשר להזיז את התור', 'אפשר לבטל?', 'האם ניתן לשנות את המועד', 'להקדים את התור', 'ביטול התור']) expect(asksTheMoveItself(q), q).toBe(true);
    for (const q of ['מה קורה עם המקדמה אם אני מבטל', 'אפשר לבטל ולקבל את הכסף', 'יש חניה', 'אפשר להביא חבר']) expect(asksTheMoveItself(q), q).toBe(false);
  });
});
