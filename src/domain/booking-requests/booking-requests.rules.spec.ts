import { describe, expect, it } from 'vitest';
import { bookingEstimateSchema, bookingRequestDetailsSchema, detailsComplete } from './booking-requests.rules.js';

describe('booking request JSON', () => {
  it('details are complete with description, placement and size', () => {
    const d = bookingRequestDetailsSchema.parse({ description: 'ורד', placement: 'אמה' });
    expect(detailsComplete(d)).toBe(false);
    expect(detailsComplete({ ...d, size: 'small' })).toBe(true);
    expect(d.references).toEqual([]);
  });

  it('inspiration pictures make the details enough once the one follow-up question was asked', () => {
    const d = bookingRequestDetailsSchema.parse({ references: ['messages/a.jpg'] });
    expect(detailsComplete(d)).toBe(false);
    expect(detailsComplete({ ...d, followUpAsked: true })).toBe(true);
    expect(detailsComplete({ ...bookingRequestDetailsSchema.parse({}), followUpAsked: true })).toBe(false);
  });

  it('an estimate range cannot be upside down', () => {
    expect(bookingEstimateSchema.safeParse({ priceMin: 800, priceMax: 500, durationMinutes: 120, deposit: 200 }).success).toBe(false);
    expect(bookingEstimateSchema.parse({ priceMin: 500, priceMax: 800, durationMinutes: 120, deposit: 200 }).sessions).toBe(1);
  });
});
