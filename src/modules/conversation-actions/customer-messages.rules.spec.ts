import type { AppointmentFacts } from '../scheduling/appointment-facts.js';
import {
  CANCELLATION_CONFIRMED_MESSAGE,
  depositConfirmedMessage,
  healthLinkReminderMessage,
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

const LOCATION = 'רחוב הדוגמה 1, תל אביב';

describe('depositConfirmedMessage', () => {
  it('summarises a tattoo with when, who, how long, the price range and the deposit', () => {
    const text = depositConfirmedMessage(tattoo, LOCATION);
    expect(text).toContain('התור שלך נקבע רשמית');
    expect(text).toContain('🗓 מועד: יום ד׳, 22.7 בשעה 14:00 עם דור');
    expect(text).toContain('💰 מחיר: ₪800–1200 (שולמה מקדמה ע״ס ₪200)');
    expect(text).toContain('📍 איפה: רחוב הדוגמה 1, תל אביב');
  });

  it('shows one number when the range is a single price, and credits the deposit for a sketch', () => {
    expect(
      depositConfirmedMessage(
        { ...tattoo, priceMin: 900, priceMax: 900 },
        LOCATION,
      ),
    ).toContain('₪900 (');
    const sketch = depositConfirmedMessage(
      { ...tattoo, kind: 'consultation', durationMinutes: 30 },
      LOCATION,
    );
    expect(sketch).toContain('מקדמה ששולמה: ₪200 (תקוזז מעלות הקעקוע)');
    expect(sketch).not.toContain('מחיר:');
  });
});

describe('fixed texts', () => {
  it('keeps the wording customers already know', () => {
    expect(CANCELLATION_CONFIRMED_MESSAGE).toBe('התור בוטל במערכת לבקשתך.');
    expect(healthLinkReminderMessage('https://form')).toContain('https://form');
  });
});
