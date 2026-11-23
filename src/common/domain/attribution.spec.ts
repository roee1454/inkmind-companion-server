import { attribution } from './attribution.js';

describe('attribution', () => {
  it('carries the actor and trims long reasons', () => {
    expect(attribution('bot', 'confirm_booking_final')).toEqual({
      actor: 'bot',
      reason: 'confirm_booking_final',
    });
    expect(attribution('staff', 'x'.repeat(300)).reason).toHaveLength(200);
  });
});
