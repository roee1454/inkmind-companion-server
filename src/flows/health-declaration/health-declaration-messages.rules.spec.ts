import { describe, expect, it } from 'vitest';
import { healthDeclarationMessages } from './health-declaration-messages.rules.js';

const input = {
  kind: 'session' as const,
  // Monday 5 October 2026, 17:00 local
  startTime: new Date(2026, 9, 5, 17, 0),
  staffName: 'רואי',
  durationMinutes: 120,
  depositDue: 150,
  priceMin: 600,
  priceMax: 800,
  settings: {
    paymentInstructions: null,
    cancellationCutoffHours: 48,
  },
};

describe('healthDeclarationMessages', () => {
  it('names the day once ("יום ב׳", not "יום יום ב׳")', () => {
    const [summary] = healthDeclarationMessages(input);
    expect(summary).toContain('🗓 מועד: יום ב׳, 5.10 בשעה 17:00 אצל רואי');
    expect(summary).not.toContain('יום יום');
    const [sketch] = healthDeclarationMessages({
      ...input,
      kind: 'consultation',
      depositDue: 0,
    });
    expect(sketch).not.toContain('יום יום');
  });

  it('words the cancellation policy in order of notice, with no self-cancel line next to the deposit rule', () => {
    const deposit = healthDeclarationMessages(input)[1];
    expect(deposit).toContain('ביטול יותר משבוע לפני התור');
    expect(deposit).toContain(
      'ביטול פחות משבוע לפני התור — המקדמה אינה מוחזרת',
    );
    expect(deposit).not.toContain('ביטול עצמאי אפשרי עד');
  });

  it('confirms a session without a deposit in one message, never asking for ₪0', () => {
    const messages = healthDeclarationMessages({ ...input, depositDue: 0 });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('התור מאושר ביומן');
    expect(messages[0]).toContain('₪600–800');
    expect(messages[0]).not.toContain('מקדמה');
    expect(messages[0]).not.toContain('₪0');
  });
});
