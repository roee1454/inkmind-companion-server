import { describe, expect, it } from 'vitest';
import { type CaughtUp, pickUpReading } from '../../interpret/catch-up.rules.js';
import type { Focus, TurnInput } from './decision.rules.js';
import { decidePickUp } from './pick-up.rules.js';

const nothing: CaughtUp = { kind: null, artist: null, description: null, placement: null, size: null, slotText: null, agreed: false };
const req = (state: Extract<Focus, { entity: 'booking_request' }>['state']): Focus => ({ entity: 'booking_request', id: 'r1', state });

function pickUp(focus: Focus, caught: Partial<CaughtUp>, extra: Partial<TurnInput> = {}, requestKind: string | null = null) {
  const c = { ...nothing, ...caught };
  const input: TurnInput = { focus, appointments: [], question: null, quick: null, reading: pickUpReading(c), unclearStreak: 0, artists: [{ id: 's1', name: 'רואי חיילי' }, { id: 's2', name: 'מאיה' }], media: 0, textless: true, deposit: null, staffSpokeLast: true, ...extra };
  return decidePickUp(input, c, requestKind);
}

describe('given back with no new message (BC-180)', () => {
  it('opens what staff said will be booked, with the artist and the details', () => {
    expect(pickUp(null, { kind: 'consultation', artist: 'רואי חיילי', description: 'כדורגל' }, { media: 1 })).toEqual({
      do: 'start_request',
      data: { kind: 'consultation', artistId: 's1', details: { description: 'כדורגל' } },
      slotText: null,
    });
  });
  it('details with no kind open a request that asks for it', () => {
    expect(pickUp(null, { description: 'כדורגל' })).toMatchObject({ do: 'start_request', data: { details: { description: 'כדורגל' } } });
  });
  it('moves nothing when nothing was settled, or when an appointment is already booked', () => {
    expect(pickUp(null, {})).toBeNull();
    expect(pickUp(null, { artist: 'מאיה' })).toBeNull();
    expect(pickUp(req('choosing_slot'), {})).toBeNull();
    expect(pickUp(req('choosing_slot'), { description: 'ורד' })).toBeNull();
    expect(pickUp({ entity: 'appointment', id: 'a1', state: 'confirmed' }, { kind: 'consultation' })).toBeNull();
  });
  it('a tattoo request becomes the consultation staff decided on', () => {
    for (const state of ['collecting_details', 'awaiting_estimate', 'choosing_slot'] as const)
      expect(pickUp(req(state), { kind: 'consultation', artist: 'מאיה', size: 10 }, {}, 'session')).toEqual({ do: 'request_event', id: 'r1', event: 'consultation_accepted', data: { kind: 'consultation', artistId: 's2', details: { size: 10 } } });
    expect(pickUp(req('choosing_artist'), { kind: 'consultation', artist: 'מאיה' }, {}, 'session')).toMatchObject({ event: 'artist_chosen', data: { kind: 'consultation', artistId: 's2' } });
  });
  it('goes on from the details, or the pictures, sent while staff answered', () => {
    expect(pickUp(req('collecting_details'), { description: 'ורד' }, {}, 'session')).toMatchObject({ event: 'details_given', data: { details: { description: 'ורד' } } });
    expect(pickUp(req('collecting_details'), {}, { media: 1 }, 'session')).toMatchObject({ event: 'details_given', data: {} });
  });
  it('a time is checked; one already on the table gives way only to a time staff offered and the customer took', () => {
    expect(pickUp(req('choosing_slot'), { slotText: '2026-12-29 14:00' })).toMatchObject({ do: 'check_slot', text: '2026-12-29 14:00' });
    expect(pickUp(req('confirming_slot'), { slotText: '2026-12-29 14:00' })).toBeNull();
    expect(pickUp(req('confirming_slot'), { slotText: '2026-12-29 14:00', agreed: true }, { agreedSlot: true })).toMatchObject({ event: 'slot_change_requested', agreed: true });
  });
});
