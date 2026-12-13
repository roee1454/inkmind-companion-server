/**
 * Where a conversation goes once staff send an appointment's quote: a booking without a deposit (a
 * free consultation, or a session quoted with deposit 0) for a customer whose health declaration is
 * valid is simply booked; otherwise the declaration comes first, then payment when there is a deposit.
 */
export function quoteTargetState(input: {
  isSketch: boolean;
  hasDeposit: boolean;
  isHealthValid: boolean;
}): {
  state: 'AWAIT_PAYMENT' | 'AWAIT_HEALTH_NOTICE' | 'AWAITING_APPOINTMENT';
  reason: string;
} {
  if (!input.hasDeposit) {
    const what = input.isSketch ? 'sketch_free' : 'no_deposit';
    return input.isHealthValid
      ? {
          state: 'AWAITING_APPOINTMENT',
          reason: `sendPriceQuoteToCustomer_${what}_confirmed`,
        }
      : {
          state: 'AWAIT_HEALTH_NOTICE',
          reason: `sendPriceQuoteToCustomer_${what}_requires_health_declaration`,
        };
  }
  return input.isHealthValid
    ? {
        state: 'AWAIT_PAYMENT',
        reason: 'sendPriceQuoteToCustomer_returning_customer_signed',
      }
    : {
        state: 'AWAIT_HEALTH_NOTICE',
        reason: 'sendPriceQuoteToCustomer_requires_health_declaration',
      };
}
