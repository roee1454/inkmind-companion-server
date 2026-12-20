import { describe, expect, it } from 'vitest';
import { acceptedEvents, transition, unreachableStates } from '../../../platform/machines/machine.rules.js';
import { bookingRequestMachine, type BookingRequestMachineFacts } from './machine.rules.js';

const facts = (over: Partial<BookingRequestMachineFacts> = {}): BookingRequestMachineFacts => ({
  kind: 'session',
  artistAway: false,
  bigPiece: false,
  detailsComplete: false,
  vagueAfterFollowUp: false,
  slotCheck: 'ok',
  staffApproval: true,
  ...over,
});

describe('bookingRequestMachine', () => {
  it('reaches every state', () => {
    expect(unreachableStates(bookingRequestMachine)).toEqual([]);
  });

  it('BC-083: a tattoo collects its details before the artist; a consultation picks the artist first, then a slot', () => {
    expect(transition(bookingRequestMachine, 'choosing_kind', 'kind_chosen', facts(), 'customer')).toMatchObject({
      to: 'collecting_details',
      effects: ['ask_missing_details'],
    });
    expect(transition(bookingRequestMachine, 'choosing_kind', 'kind_chosen', facts({ detailsComplete: true }), 'customer')).toMatchObject({ to: 'choosing_artist' });
    expect(transition(bookingRequestMachine, 'choosing_kind', 'kind_chosen', facts({ bigPiece: true }), 'customer')).toMatchObject({ to: 'choosing_artist' });
    expect(transition(bookingRequestMachine, 'choosing_artist', 'artist_chosen', facts({ detailsComplete: true }), 'customer')).toMatchObject({ to: 'awaiting_estimate' });
    expect(transition(bookingRequestMachine, 'collecting_details', 'consultation_accepted', facts({ kind: 'consultation' }), 'customer')).toMatchObject({ to: 'choosing_artist' });
    expect(transition(bookingRequestMachine, 'choosing_artist', 'artist_chosen', facts({ kind: 'consultation' }), 'customer')).toMatchObject({
      to: 'choosing_slot',
    });
  });

  it('R12: asks about the artist even when the studio has one', () => {
    expect(transition(bookingRequestMachine, 'choosing_kind', 'kind_chosen', facts({ kind: 'consultation' }), 'customer')).toMatchObject({
      to: 'choosing_artist',
      effects: ['list_artists'],
    });
  });

  it('an artist on vacation asks whether the return date suits before moving on', () => {
    expect(transition(bookingRequestMachine, 'choosing_artist', 'artist_chosen', facts({ artistAway: true }), 'customer')).toMatchObject({
      to: 'choosing_artist',
      effects: ['ask_artist_return_ok'],
    });
    expect(transition(bookingRequestMachine, 'choosing_artist', 'artist_return_accepted', facts({ detailsComplete: true }), 'customer')).toMatchObject({
      to: 'awaiting_estimate',
    });
  });

  it('a big piece goes to the consultation branch, complete details go to the artist', () => {
    expect(transition(bookingRequestMachine, 'collecting_details', 'details_given', facts({ bigPiece: true, detailsComplete: true }), 'customer')).toMatchObject({
      to: 'choosing_artist',
      effects: ['switch_to_consultation', 'list_artists'],
    });
    expect(transition(bookingRequestMachine, 'collecting_details', 'details_given', facts({ detailsComplete: true }), 'customer')).toMatchObject({
      to: 'choosing_artist',
      effects: ['list_artists'],
    });
    expect(transition(bookingRequestMachine, 'collecting_details', 'details_given', facts({ vagueAfterFollowUp: true }), 'customer')).toMatchObject({
      to: 'collecting_details',
      effects: ['suggest_consultation'],
    });
  });

  it('only staff give the estimate', () => {
    expect(transition(bookingRequestMachine, 'awaiting_estimate', 'staff_estimated', facts(), 'customer')).toMatchObject({
      ok: false,
      reason: 'actor_not_allowed',
    });
  });

  it('a taken slot offers alternatives, a slot against the rules is explained', () => {
    expect(transition(bookingRequestMachine, 'choosing_slot', 'slot_proposed', facts({ slotCheck: 'taken' }), 'customer')).toMatchObject({
      to: 'choosing_slot',
      effects: ['offer_alternatives'],
    });
    expect(transition(bookingRequestMachine, 'choosing_slot', 'slot_proposed', facts({ slotCheck: 'invalid' }), 'customer')).toMatchObject({
      effects: ['explain_slot_invalid'],
    });
  });

  it('a confirmed slot waits for staff with a soft hold, or is held at once when approval is off', () => {
    expect(transition(bookingRequestMachine, 'confirming_slot', 'slot_confirmed', facts(), 'customer')).toMatchObject({
      to: 'awaiting_staff',
      effects: ['soft_hold', 'open_approval_card', 'tell_checking_with_staff'],
    });
    expect(transition(bookingRequestMachine, 'confirming_slot', 'slot_confirmed', facts({ staffApproval: false }), 'customer')).toMatchObject({
      to: 'approved',
      effects: ['create_held_appointment'],
    });
  });

  it('a slot taken between the question and the yes is apologized for', () => {
    expect(transition(bookingRequestMachine, 'confirming_slot', 'slot_confirmed', facts({ slotCheck: 'taken' }), 'customer')).toMatchObject({
      to: 'choosing_slot',
      effects: ['apologize_slot_taken', 'offer_alternatives'],
    });
  });

  it('staff rejection returns to the slot with the reason; a change of mind releases the soft hold', () => {
    expect(transition(bookingRequestMachine, 'awaiting_staff', 'staff_rejected', facts(), 'staff')).toMatchObject({
      to: 'choosing_slot',
      effects: ['release_soft_hold', 'send_rejection_reason', 'ask_slot'],
    });
    expect(transition(bookingRequestMachine, 'awaiting_staff', 'slot_change_requested', facts(), 'customer')).toMatchObject({
      effects: ['release_soft_hold', 'withdraw_approval_card', 'ask_slot'],
    });
  });

  it('nudges and abandons only states that wait for the customer', () => {
    expect(acceptedEvents(bookingRequestMachine, 'choosing_slot')).toContain('abandon_due');
    expect(acceptedEvents(bookingRequestMachine, 'awaiting_estimate')).not.toContain('abandon_due');
    expect(acceptedEvents(bookingRequestMachine, 'awaiting_staff')).not.toContain('nudge_due');
    expect(transition(bookingRequestMachine, 'confirming_slot', 'nudge_due', facts(), 'timer')).toMatchObject({
      to: 'confirming_slot',
      effects: ['send_nudge'],
    });
  });

  it('the customer can cancel from every open state', () => {
    for (const s of bookingRequestMachine.states.filter((s) => !bookingRequestMachine.final.includes(s)))
      expect(transition(bookingRequestMachine, s, 'cancelled', facts(), 'customer')).toMatchObject({ ok: true, to: 'cancelled' });
  });
});
