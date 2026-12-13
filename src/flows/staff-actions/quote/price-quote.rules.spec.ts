import { quoteTargetState } from './price-quote.rules.js';

describe('quoteTargetState', () => {
  it('books a free consultation straight away for a customer with a valid declaration', () => {
    expect(
      quoteTargetState({
        isSketch: true,
        hasDeposit: false,
        isHealthValid: true,
      }),
    ).toEqual({
      state: 'AWAITING_APPOINTMENT',
      reason: 'sendPriceQuoteToCustomer_sketch_free_confirmed',
    });
  });

  it('asks for the declaration first when a free consultation has none valid', () => {
    expect(
      quoteTargetState({
        isSketch: true,
        hasDeposit: false,
        isHealthValid: false,
      }).state,
    ).toBe('AWAIT_HEALTH_NOTICE');
  });

  it('goes on to payment for a priced booking, after the declaration when it is not valid', () => {
    expect(
      quoteTargetState({
        isSketch: false,
        hasDeposit: true,
        isHealthValid: true,
      }).state,
    ).toBe('AWAIT_PAYMENT');
    expect(
      quoteTargetState({
        isSketch: false,
        hasDeposit: true,
        isHealthValid: false,
      }).state,
    ).toBe('AWAIT_HEALTH_NOTICE');
    expect(
      quoteTargetState({
        isSketch: true,
        hasDeposit: true,
        isHealthValid: true,
      }).state,
    ).toBe('AWAIT_PAYMENT');
  });

  it('books a session quoted without a deposit as it is: no payment step', () => {
    expect(
      quoteTargetState({
        isSketch: false,
        hasDeposit: false,
        isHealthValid: true,
      }),
    ).toEqual({
      state: 'AWAITING_APPOINTMENT',
      reason: 'sendPriceQuoteToCustomer_no_deposit_confirmed',
    });
    expect(
      quoteTargetState({
        isSketch: false,
        hasDeposit: false,
        isHealthValid: false,
      }).state,
    ).toBe('AWAIT_HEALTH_NOTICE');
  });
});
