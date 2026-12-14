import { describe, expect, it } from 'vitest';
import { offerStart, placeInLine, windowAround, type WaitlistCandidate } from './waitlist.rules.js';

const now = new Date(2026, 11, 14, 12, 0);
const slot = { staffId: 's1', start: new Date(2026, 11, 24, 13, 0), durationMinutes: 120, customerId: 'c-freed' };
const base: WaitlistCandidate = { id: 'w1', customerId: 'c1', preferredStaffId: null, current: null, wantedStart: null, window: windowAround(slot.start), offeredSlots: [] };

describe('windowAround', () => {
  it('is the weekday of the asked slot, two hours either side', () => {
    expect(windowAround(new Date(2026, 11, 24, 13, 30))).toEqual({ days: [4], from: '11:30', to: '15:30' });
  });
});

describe('offerStart', () => {
  it('offers a slot in the window, never to the customer who freed it or twice to the same entry', () => {
    expect(offerStart(base, slot, now)).toEqual(slot.start);
    expect(offerStart({ ...base, customerId: 'c-freed' }, slot, now)).toBeNull();
    expect(offerStart({ ...base, offeredSlots: [slot.start] }, slot, now)).toBeNull();
    expect(offerStart({ ...base, preferredStaffId: 's2' }, slot, now)).toBeNull();
    expect(offerStart({ ...base, window: windowAround(new Date(2026, 11, 24, 18, 0)) }, slot, now)).toBeNull();
  });
  it('an entry with an appointment takes only its wanted slot, with the same artist', () => {
    const withAppt = { ...base, window: null, current: { staffId: 's1', durationMinutes: 60 }, wantedStart: new Date(2026, 11, 24, 14, 0) };
    expect(offerStart(withAppt, slot, now)).toEqual(withAppt.wantedStart);
    expect(offerStart({ ...withAppt, wantedStart: new Date(2026, 11, 24, 14, 30) }, slot, now)).toBeNull();
    expect(offerStart({ ...withAppt, current: { staffId: 's2', durationMinutes: 60 } }, slot, now)).toBeNull();
  });
  it('a slot today is not offered', () => {
    expect(offerStart(base, { ...slot, start: new Date(2026, 11, 14, 18, 0) }, now)).toBeNull();
  });
});

describe('placeInLine', () => {
  it('counts the entries ahead for the same artist or any', () => {
    const at = (d: number) => new Date(2026, 11, d);
    const active = [
      { createdAt: at(1), preferredStaffId: 's1' },
      { createdAt: at(2), preferredStaffId: 's2' },
      { createdAt: at(3), preferredStaffId: null },
    ];
    expect(placeInLine({ createdAt: at(4), preferredStaffId: 's1' }, active)).toBe(3);
    expect(placeInLine({ createdAt: at(4), preferredStaffId: null }, active)).toBe(4);
    expect(placeInLine({ createdAt: at(1), preferredStaffId: 's1' }, active)).toBe(1);
  });
});
