import { billedTotal, collectedTotal } from './revenue.rules.js';

describe('revenue', () => {
  it('collects verified money net of verified refunds only', () => {
    expect(
      collectedTotal([
        { kind: 'deposit', amount: 200, status: 'verified' },
        { kind: 'payment', amount: 300, status: 'verified' },
        { kind: 'refund', amount: 50, status: 'verified' },
        { kind: 'payment', amount: 999, status: 'pending_verification' },
        { kind: 'deposit', amount: 999, status: 'voided' },
      ]),
    ).toBe(450);
  });

  it('bills the final price of completed, charged sessions, never an estimate', () => {
    expect(
      billedTotal([
        { status: 'completed', finalPrice: 900, chargeWaived: false },
        { status: 'completed', finalPrice: 400, chargeWaived: true },
        { status: 'confirmed', finalPrice: 700, chargeWaived: false },
        { status: 'completed', finalPrice: null, chargeWaived: false },
      ]),
    ).toBe(900);
  });
});
