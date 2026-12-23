import { describe, expect, it } from 'vitest';
import { MIN_INQUIRIES_FOR_BEST_SOURCE, periodRange, summarize } from './analytics.rules.js';
import type { InquiryReading } from './inquiry.rules.js';

const reading = (over: Partial<InquiryReading> = {}): InquiryReading => ({ source: 'unknown', asked: false, quoted: false, reserved: false, booked: false, stop: 'no_request', artist: null, style: null, ...over });
const booked = (over: Partial<InquiryReading> = {}) => reading({ asked: true, quoted: true, reserved: true, booked: true, stop: null, ...over });
const times = <T>(n: number, make: () => T): T[] => Array.from({ length: n }, make);

describe('periodRange', () => {
  it('is the last N days up to now', () => {
    const now = new Date('2026-12-23T12:00:00Z');
    expect(periodRange('30d', now)).toEqual({ from: new Date('2026-11-23T12:00:00Z'), to: now, days: 30 });
    expect(periodRange('365d', now).from).toEqual(new Date('2025-12-23T12:00:00Z'));
  });
});

describe('summarize', () => {
  it('is all zeros and empty lists with no inquiries', () => {
    expect(summarize([])).toEqual({ inquiries: 0, journey: { asked: 0, quoted: 0, reserved: 0, booked: 0 }, sources: [], bestSource: null, stops: [], artists: [], styles: [] });
  });

  it('counts how many inquiries reached each point, each on its own', () => {
    const s = summarize([reading(), reading({ asked: true, stop: 'details' }), reading({ asked: true, reserved: true, stop: 'hold' }), booked()]);
    expect(s.inquiries).toBe(4);
    expect(s.journey).toEqual({ asked: 3, quoted: 1, reserved: 2, booked: 1 });
  });

  it('lists the sources by inquiries, with other and unknown last whatever their size', () => {
    const s = summarize([...times(4, () => reading()), ...times(2, () => reading({ source: 'tiktok' })), ...times(3, () => booked({ source: 'instagram' })), reading({ source: 'other' })]);
    expect(s.sources).toEqual([
      { source: 'instagram', inquiries: 3, booked: 3 },
      { source: 'tiktok', inquiries: 2, booked: 0 },
      { source: 'other', inquiries: 1, booked: 0 },
      { source: 'unknown', inquiries: 4, booked: 0 },
    ]);
  });

  it('names the best source by the share that booked, among known sources with enough inquiries', () => {
    const s = summarize([
      ...times(10, () => reading({ source: 'instagram' })),
      ...times(2, () => booked({ source: 'instagram' })),
      ...times(2, () => reading({ source: 'referral' })),
      ...times(3, () => booked({ source: 'referral' })),
      // All booked, but too few to say anything.
      ...times(MIN_INQUIRIES_FOR_BEST_SOURCE - 1, () => booked({ source: 'google' })),
      ...times(6, () => booked({ source: 'unknown' })),
    ]);
    expect(s.bestSource).toEqual({ source: 'referral', inquiries: 5, booked: 3 });
  });

  it('names no best source while none has enough inquiries, or none booked', () => {
    expect(summarize(times(4, () => booked({ source: 'instagram' }))).bestSource).toBeNull();
    expect(summarize(times(8, () => reading({ source: 'instagram' }))).bestSource).toBeNull();
  });

  it('lists the stops by size, then who waits for the studio and who is still on the way', () => {
    const s = summarize([
      ...times(5, () => reading({ stop: 'in_progress' })),
      ...times(4, () => reading({ stop: 'waiting_studio' })),
      ...times(2, () => reading({ stop: 'details' })),
      ...times(3, () => reading({ stop: 'no_request' })),
      booked(),
    ]);
    expect(s.stops).toEqual([
      { stop: 'no_request', count: 3 },
      { stop: 'details', count: 2 },
      { stop: 'waiting_studio', count: 4 },
      { stop: 'in_progress', count: 5 },
    ]);
  });

  it('counts artists among the inquiries that reached one, no preference last', () => {
    const s = summarize([...times(3, () => reading({ artist: { staffId: null } })), reading({ artist: { staffId: 'a' } }), booked({ artist: { staffId: 'a' } }), reading()]);
    expect(s.artists).toEqual([
      { staffId: 'a', inquiries: 2, booked: 1 },
      { staffId: null, inquiries: 3, booked: 0 },
    ]);
  });

  it('counts styles among the inquiries that asked to book, unspecified last', () => {
    const s = summarize([...times(3, () => reading({ style: 'unspecified' })), ...times(2, () => reading({ style: 'fine_line' })), reading({ style: 'realism' }), reading()]);
    expect(s.styles).toEqual([
      { style: 'fine_line', inquiries: 2 },
      { style: 'realism', inquiries: 1 },
      { style: 'unspecified', inquiries: 3 },
    ]);
  });
});
