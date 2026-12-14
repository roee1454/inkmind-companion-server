import { describe, expect, it } from 'vitest';
import { appointmentFacts, depositFor, reactionsToAppointment, requirementsMet } from './booking-engine.rules.js';

const base = {
  healthForm: null,
  deposit: null,
  startTime: new Date('2027-01-10T10:00:00Z'),
  now: new Date('2027-01-05T10:00:00Z'),
  cancellationCutoffHours: 48,
  kind: 'session' as const,
  finalPrice: null,
  chargeWaived: false,
};

describe('booking engine reactions', () => {
  it('A7: with nothing required the appointment is ready at once', () => {
    expect(requirementsMet({ healthForm: null, deposit: null })).toBe(true);
    expect(requirementsMet({ healthForm: 'signed', deposit: 'required' })).toBe(false);
    expect(requirementsMet({ healthForm: 'signed', deposit: 'verified' })).toBe(true);
  });

  it('A5: a proof or a flagged form waiting for staff stops the hold clock', () => {
    expect(appointmentFacts({ ...base, deposit: 'proof_received' }).staffReviewPending).toBe(true);
    expect(appointmentFacts({ ...base, healthForm: 'staff_review' }).staffReviewPending).toBe(true);
  });

  it('A13 and A14: the cutoff decides who cancels', () => {
    expect(appointmentFacts(base).aboveCancelCutoff).toBe(true);
    expect(appointmentFacts({ ...base, now: new Date('2027-01-09T14:00:00Z') }).aboveCancelCutoff).toBe(false);
  });

  it('a session closes only with a price or a waiver, a consultation always', () => {
    expect(appointmentFacts(base).closable).toBe(false);
    expect(appointmentFacts({ ...base, kind: 'consultation' }).closable).toBe(true);
    expect(appointmentFacts({ ...base, chargeWaived: true }).closable).toBe(true);
  });

  it('an ended appointment settles its deposit and voids an unsigned form', () => {
    expect(reactionsToAppointment('hold_expired')).toEqual({ deposit: 'appointment_cancelled', healthForm: 'appointment_ended' });
    // BC-040: a moved appointment's deposit goes with it to the new one, untouched.
    expect(reactionsToAppointment('moved').deposit).toBeNull();
    expect(reactionsToAppointment('confirmed')).toEqual({ deposit: null, healthForm: null });
  });

  it('a deposit per kind waits for the form when one is needed', () => {
    const amounts = { depositConsultation: null, depositSession: 300, depositTouchUp: null };
    expect(depositFor('consultation', amounts, true)).toBeNull();
    expect(depositFor('session', amounts, true)).toEqual({ amount: 300, state: 'awaiting_form' });
    expect(depositFor('session', amounts, false)).toEqual({ amount: 300, state: 'required' });
  });
});
