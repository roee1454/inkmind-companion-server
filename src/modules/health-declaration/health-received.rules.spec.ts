import { describe, expect, it } from 'vitest';
import type { AppointmentFacts } from '../scheduling/appointment-facts.js';
import {
  healthReceivedMessages,
  isFreeSketch,
} from './health-received.rules.js';

// Wednesday 2026-07-22 14:00 (local).
const tattoo: AppointmentFacts = {
  startTime: new Date(2026, 6, 22, 14, 0),
  staffName: 'דור',
  kind: 'session',
  durationMinutes: 180,
  depositAmount: 200,
  priceMin: 800,
  priceMax: 1200,
  tattooDescription: 'ורד',
};

const input = (
  overrides: Partial<Parameters<typeof healthReceivedMessages>[0]>,
) => ({
  appointment: tattoo,
  freeSketch: false,
  depositAmount: 200,
  paymentInstructions: 'ביט 050-0000000',
  cancellationPolicyText: 'מדיניות ביטולים',
  locationText: 'רחוב הדוגמה 1',
  ...overrides,
});

describe('isFreeSketch', () => {
  it('is a consultation with no deposit, and nothing else', () => {
    expect(isFreeSketch({ kind: 'consultation', depositAmount: null })).toBe(
      true,
    );
    expect(isFreeSketch({ kind: 'consultation', depositAmount: 0 })).toBe(true);
    expect(isFreeSketch({ kind: 'consultation', depositAmount: 100 })).toBe(
      false,
    );
    expect(isFreeSketch({ kind: 'session', depositAmount: 0 })).toBe(false);
    expect(isFreeSketch(null)).toBe(false);
  });
});

describe('healthReceivedMessages', () => {
  it('sends the booking summary and then how to pay, with the studio policy', () => {
    const [summary, payment, ...rest] = healthReceivedMessages(input({}));
    expect(rest).toEqual([]);
    expect(summary).toContain('הצהרת הבריאות נקלטה בהצלחה');
    expect(summary).toContain('🗓 מועד: יום ד׳, 22.7 בשעה 14:00 אצל דור');
    expect(summary).toContain('💰 מחיר משוער: ₪800–1200.');
    expect(payment).toContain('מקדמה על סך ₪200');
    expect(payment).toContain('ביט 050-0000000');
    expect(payment).toContain('מדיניות ביטולים');
  });

  it('leaves the payment details out when there are none', () => {
    const [, payment] = healthReceivedMessages(
      input({ paymentInstructions: null }),
    );
    expect(payment).not.toContain('📲');
  });

  it('confirms a free sketch in one message with the place', () => {
    const messages = healthReceivedMessages(
      input({
        freeSketch: true,
        appointment: { ...tattoo, kind: 'consultation', depositAmount: null },
      }),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('פגישת הייעוץ מאושרת ביומן');
    expect(messages[0]).toContain('עד שעה');
    expect(messages[0]).toContain('רחוב הדוגמה 1');
  });

  it('still works without an appointment', () => {
    const [summary] = healthReceivedMessages(input({ appointment: null }));
    expect(summary).not.toContain('🗓');
    expect(summary).not.toContain('מחיר');
  });
});
