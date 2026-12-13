import { describe, expect, it } from 'vitest';
import {
  PENDING_ACTION_TTL_MS,
  cancellationConfirmed,
} from './pending-action.rules.js';

const now = new Date('2026-12-13T12:00:00Z');
const at = (msAgo: number) => new Date(now.getTime() - msAgo);
const pending = (msAgo: number, appointmentId = 'a1') => ({
  kind: 'cancel_appointment' as const,
  appointmentId,
  askedAt: at(msAgo).toISOString(),
});

describe('cancellationConfirmed', () => {
  it('accepts a reply written after a recent question about the same appointment', () => {
    expect(
      cancellationConfirmed({
        pending: pending(60_000),
        appointmentId: 'a1',
        lastInboundAt: at(10_000),
        now,
      }),
    ).toBe(true);
  });

  it('does not accept a question and its answer in the same turn', () => {
    expect(
      cancellationConfirmed({
        pending: pending(10_000),
        appointmentId: 'a1',
        lastInboundAt: at(60_000),
        now,
      }),
    ).toBe(false);
  });

  it('does not accept an old question, another appointment, or no question', () => {
    const base = { appointmentId: 'a1', lastInboundAt: at(1_000), now };
    expect(
      cancellationConfirmed({
        ...base,
        pending: pending(PENDING_ACTION_TTL_MS + 1_000),
      }),
    ).toBe(false);
    expect(
      cancellationConfirmed({ ...base, pending: pending(60_000, 'a2') }),
    ).toBe(false);
    expect(cancellationConfirmed({ ...base, pending: null })).toBe(false);
  });
});
