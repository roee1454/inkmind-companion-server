import {
  canChangeAppointmentStatus,
  completionNeedsPrice,
  statusStamps,
} from './appointment.rules.js';
import { attribution } from '../../platform/history/attribution.js';

describe('attribution', () => {
  it('carries the actor and trims long reasons', () => {
    expect(attribution('bot', 'confirm_booking_final')).toEqual({
      actor: 'bot',
      reason: 'confirm_booking_final',
    });
    expect(attribution('staff', 'x'.repeat(300)).reason).toHaveLength(200);
  });
});

describe('canChangeAppointmentStatus', () => {
  it('allows the everyday moves and corrections', () => {
    expect(canChangeAppointmentStatus('pending', 'confirmed')).toBe(true);
    expect(canChangeAppointmentStatus('confirmed', 'no_show')).toBe(true);
    expect(canChangeAppointmentStatus('completed', 'no_show')).toBe(true);
    expect(canChangeAppointmentStatus('cancelled', 'confirmed')).toBe(true);
    expect(canChangeAppointmentStatus('completed', 'completed')).toBe(true);
  });

  it('refuses edits that rewrite what happened', () => {
    expect(canChangeAppointmentStatus('completed', 'cancelled')).toBe(false);
    expect(canChangeAppointmentStatus('completed', 'pending')).toBe(false);
    expect(canChangeAppointmentStatus('cancelled', 'completed')).toBe(false);
    expect(canChangeAppointmentStatus('cancelled', 'no_show')).toBe(false);
  });
});

describe('completionNeedsPrice', () => {
  const base = {
    to: 'completed',
    finalPrice: null,
    chargeWaived: false,
  } as const;

  it('requires a price or a waiver for sessions and touch-ups', () => {
    expect(completionNeedsPrice({ ...base, kind: 'session' })).toBe(true);
    expect(completionNeedsPrice({ ...base, kind: 'touch_up' })).toBe(true);
    expect(
      completionNeedsPrice({ ...base, kind: 'session', finalPrice: 0 }),
    ).toBe(true);
    expect(
      completionNeedsPrice({ ...base, kind: 'session', finalPrice: 900 }),
    ).toBe(false);
    expect(
      completionNeedsPrice({ ...base, kind: 'touch_up', chargeWaived: true }),
    ).toBe(false);
  });

  it('lets consultations and other statuses through', () => {
    expect(completionNeedsPrice({ ...base, kind: 'consultation' })).toBe(false);
    expect(
      completionNeedsPrice({ ...base, kind: 'session', to: 'confirmed' }),
    ).toBe(false);
  });
});

describe('statusStamps', () => {
  const now = new Date('2026-09-01T10:00:00Z');
  const blank = { confirmedAt: null, cancelledBy: null };

  it('stamps nothing when the status did not change', () => {
    expect(
      statusStamps({
        from: 'pending',
        to: 'pending',
        actor: 'staff',
        now,
        current: blank,
      }),
    ).toEqual({});
  });

  it('stamps the first confirmation and keeps it on a later one', () => {
    expect(
      statusStamps({
        from: 'pending',
        to: 'confirmed',
        actor: 'staff',
        now,
        current: blank,
      }),
    ).toEqual({ statusChangedAt: now, confirmedAt: now });
    const earlier = new Date('2026-08-01T10:00:00Z');
    expect(
      statusStamps({
        from: 'pending',
        to: 'confirmed',
        actor: 'staff',
        now,
        current: { ...blank, confirmedAt: earlier },
      }),
    ).toEqual({ statusChangedAt: now });
  });

  it('stamps completion', () => {
    expect(
      statusStamps({
        from: 'confirmed',
        to: 'completed',
        actor: 'staff',
        now,
        current: blank,
      }),
    ).toMatchObject({ completedAt: now });
  });

  it('derives who cancelled from the actor, unless stated explicitly', () => {
    const cancel = (
      actor: 'customer' | 'bot' | 'staff' | 'system',
      cancelledBy?: 'customer',
    ) =>
      statusStamps({
        from: 'pending',
        to: 'cancelled',
        actor,
        now,
        current: blank,
        cancelledBy,
      }).cancelledBy;
    expect(cancel('customer')).toBe('customer');
    expect(cancel('bot')).toBe('customer');
    expect(cancel('staff')).toBe('studio');
    expect(cancel('system')).toBe('system');
    expect(cancel('staff', 'customer')).toBe('customer');
  });

  it('keeps a cancellation attribution that was already on the record', () => {
    expect(
      statusStamps({
        from: 'pending',
        to: 'cancelled',
        actor: 'staff',
        now,
        current: { confirmedAt: null, cancelledBy: 'customer' },
      }).cancelledBy,
    ).toBe('customer');
  });

  it('clears the cancellation facts when the appointment is reinstated', () => {
    expect(
      statusStamps({
        from: 'cancelled',
        to: 'pending',
        actor: 'staff',
        now,
        current: { confirmedAt: null, cancelledBy: 'studio' },
      }),
    ).toMatchObject({ cancelledAt: null, cancelledBy: null });
  });

  it('treats a new appointment (no previous status) as a change', () => {
    expect(
      statusStamps({
        from: null,
        to: 'pending',
        actor: 'bot',
        now,
        current: blank,
      }),
    ).toEqual({ statusChangedAt: now });
  });
});
