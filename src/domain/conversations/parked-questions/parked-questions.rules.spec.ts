import { describe, expect, it } from 'vitest';
import { askedAgainNotice, customerWordsOf, parkVerdict, topicKeyOf } from './parked-questions.rules.js';

describe('parked question rules (BC-087)', () => {
  it('parks what staff can answer, hands a medical question to a person, and never parks price or private data', () => {
    expect(parkVerdict('parking')).toEqual({ do: 'park', topic: 'parking' });
    expect(parkVerdict('other')).toEqual({ do: 'park', topic: 'other' });
    expect(parkVerdict('health')).toEqual({ do: 'handoff' });
    expect(parkVerdict('price')).toEqual({ do: 'drop' });
    expect(parkVerdict('private_data')).toEqual({ do: 'drop' });
  });

  it('keys a question by its topic, and an `other` one by its normalised words', () => {
    expect(topicKeyOf('parking', 'יש חניה?')).toBe('parking');
    expect(topicKeyOf('other', 'אפשר להביא את הכלב?')).toBe(topicKeyOf('other', 'אפשר להביא את  הכלב'));
    expect(topicKeyOf('other', 'והכלב?')).toBe(topicKeyOf('other', 'כלב'));
    expect(topicKeyOf('other', 'א'.repeat(200))).toHaveLength('other:'.length + 60);
  });

  it('tells staff the customer asked again at most once an hour', () => {
    const at = new Date('2026-12-20T10:00:00Z');
    expect(askedAgainNotice(at, new Date('2026-12-20T10:30:00Z'))).toBe(false);
    expect(askedAgainNotice(at, new Date('2026-12-20T11:00:00Z'))).toBe(true);
  });

  it('keeps up to 300 characters of the customer\'s words', () => {
    expect(customerWordsOf('  ')).toBeNull();
    expect(customerWordsOf('x'.repeat(400))).toHaveLength(300);
  });
});
