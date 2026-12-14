import {
  CANCELLATION_CONFIRMED_MESSAGE,
  depositConfirmedMessage,
  healthConfirmedMessages,
  healthLinkReminderMessage,
  type AppointmentFacts,
} from './customer-messages.rules.js';

// Wednesday 2026-07-22 14:00 (local).
const start = new Date(2026, 6, 22, 14, 0);
const tattoo: AppointmentFacts = {
  startTime: start,
  staffName: 'דור',
  kind: 'session',
  durationMinutes: 180,
  depositAmount: 200,
  priceMin: 800,
  priceMax: 1200,
  tattooDescription: 'ורד',
};

describe('depositConfirmedMessage', () => {
  it('summarises a tattoo with when, who, how long, the price range and the deposit', () => {
    const text = depositConfirmedMessage(tattoo);
    expect(text).toContain('התור שלך נקבע רשמית');
    expect(text).toContain('מועד: יום ד׳, 22.7 בשעה 14:00 עם דור');
    expect(text).toContain('מחיר: ₪800–1200 (שולמה מקדמה ע״ס ₪200)');
    expect(text).toContain('📍 איפה:');
  });

  it('shows one number when the range is a single price, and credits the deposit for a sketch', () => {
    expect(
      depositConfirmedMessage({ ...tattoo, priceMin: 900, priceMax: 900 }),
    ).toContain('₪900 (');
    const sketch = depositConfirmedMessage({
      ...tattoo,
      kind: 'consultation',
      durationMinutes: 30,
    });
    expect(sketch).toContain('מקדמה ששולמה: ₪200 (תקוזז מעלות הקעקוע)');
    expect(sketch).not.toContain('מחיר:');
  });
});

describe('healthConfirmedMessages', () => {
  it('sends the booking summary and then how to pay, with the studio policy', () => {
    const [summary, payment] = healthConfirmedMessages({
      appointment: tattoo,
      depositAmount: 200,
      paymentInstructions: 'ביט 050-0000000',
      cancellationPolicyText: 'מדיניות ביטולים',
    });
    expect(summary).toContain('הצהרת הבריאות אושרה בהצלחה');
    expect(summary).toContain('מועד: יום ד׳, 22.7 בשעה 14:00 אצל דור');
    expect(summary).toContain('מחיר משוער: ₪800–1200.');
    expect(payment).toContain('מקדמה בסך ₪200');
    expect(payment).toContain('ביט 050-0000000');
    expect(payment).toContain('מדיניות ביטולים');
  });

  it('leaves the price out for a sketch and the payment details out when there are none', () => {
    const [summary, payment] = healthConfirmedMessages({
      appointment: { ...tattoo, kind: 'consultation' },
      depositAmount: 100,
      paymentInstructions: null,
      cancellationPolicyText: 'x',
    });
    expect(summary).not.toContain('מחיר משוער');
    expect(payment).not.toContain('לתשלום (');
  });

  it('still works without an appointment', () => {
    const [summary] = healthConfirmedMessages({
      appointment: null,
      depositAmount: 100,
      paymentInstructions: null,
      cancellationPolicyText: 'x',
    });
    expect(summary).not.toContain('מועד:');
  });
});

describe('fixed texts', () => {
  it('keeps the wording customers already know', () => {
    expect(CANCELLATION_CONFIRMED_MESSAGE).toBe('התור בוטל במערכת לבקשתך.');
    expect(healthLinkReminderMessage('https://form')).toContain('https://form');
  });
});
