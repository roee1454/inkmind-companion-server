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
  it('BC-105: only on the day the customer asked for, not the same weekday of another week', () => {
    expect(offerStart({ ...base, wantedStart: new Date(2026, 11, 24, 12, 0) }, slot, now)).toEqual(slot.start);
    expect(offerStart({ ...base, wantedStart: new Date(2026, 11, 17, 13, 0) }, slot, now)).toBeNull();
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
      { createdAt: at(1), preferredStaffId: 's1', wantedStart: null, window: null },
      { createdAt: at(2), preferredStaffId: 's2', wantedStart: null, window: null },
      { createdAt: at(3), preferredStaffId: null, wantedStart: null, window: null },
    ];
    expect(placeInLine({ createdAt: at(4), preferredStaffId: 's1', wantedStart: null, window: null }, active)).toBe(3);
    expect(placeInLine({ createdAt: at(4), preferredStaffId: null, wantedStart: null, window: null }, active)).toBe(4);
    expect(placeInLine({ createdAt: at(1), preferredStaffId: 's1', wantedStart: null, window: null }, active)).toBe(1);
  });
  it('BC-105: someone waiting for the same hours on another date is not ahead', () => {
    const entry = (d: number, day: number) => ({ createdAt: new Date(2026, 11, d), preferredStaffId: null, wantedStart: new Date(2026, 11, day, 13, 0), window: windowAround(new Date(2026, 11, day, 13, 0)) });
    expect(placeInLine(entry(3, 24), [entry(1, 17), entry(2, 24)])).toBe(2);
  });
  it('B-71: counts only the entries waiting for an overlapping time', () => {
    const at = (d: number) => new Date(2026, 11, d);
    const tuesdayMorning = { days: [2], from: '09:00', to: '12:00' };
    const fridayEvening = { days: [5], from: '18:00', to: '22:00' };
    const active = [
      { createdAt: at(1), preferredStaffId: null, wantedStart: null, window: tuesdayMorning },
      { createdAt: at(2), preferredStaffId: null, wantedStart: new Date(2026, 11, 25, 19, 0), window: null },
      { createdAt: at(3), preferredStaffId: null, wantedStart: new Date(2026, 11, 22, 10, 0), window: null },
    ];
    expect(placeInLine({ createdAt: at(4), preferredStaffId: null, wantedStart: null, window: fridayEvening }, active)).toBe(2);
    expect(placeInLine({ createdAt: at(4), preferredStaffId: null, wantedStart: null, window: tuesdayMorning }, active)).toBe(3);
  });
});

describe('windowAround with the hours the customer said (B-70)', () => {
  it('keeps "בערב" as the evening, not two hours around one start', () => {
    expect(windowAround(new Date(2026, 11, 24, 18, 0), { from: 18, to: 22 })).toEqual({ days: [4], from: '18:00', to: '22:00' });
    expect(windowAround(new Date(2026, 11, 24, 17, 0), { from: 17, to: 24 })).toEqual({ days: [4], from: '17:00', to: '23:59' });
  });
});
