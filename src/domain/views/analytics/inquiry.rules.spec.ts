import { describe, expect, it } from 'vitest';
import { analyticsSource, readInquiry, type Inquiry, type InquiryAppointment, type InquiryRequest } from './inquiry.rules.js';

const now = new Date('2026-12-23T12:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);

const request = (over: Partial<InquiryRequest> = {}): InquiryRequest => ({
  state: 'collecting_details',
  droppedFrom: null,
  staffId: null,
  anyArtist: false,
  style: null,
  quoted: false,
  createdAt: daysAgo(10),
  updatedAt: daysAgo(10),
  ...over,
});
const appointment = (over: Partial<InquiryAppointment> = {}): InquiryAppointment => ({
  status: 'pending',
  staffId: 's1',
  confirmedAt: null,
  cancelledBy: null,
  quoted: false,
  createdAt: daysAgo(8),
  ...over,
});
const inquiry = (over: Partial<Inquiry> = {}): Inquiry => ({ createdAt: daysAgo(12), source: null, requests: [], appointments: [], ...over });
const read = (over: Partial<Inquiry> = {}) => readInquiry(inquiry(over), now);

describe('analyticsSource', () => {
  it('keeps the known sources, and says unknown for a placeholder', () => {
    expect(analyticsSource('instagram')).toBe('instagram');
    expect(analyticsSource('walk-in')).toBe('walk-in');
    for (const placeholder of [null, '', 'unknown', 'whatsapp', 'google_form']) expect(analyticsSource(placeholder)).toBe('unknown');
  });

  it('counts a source staff typed that is none of the known ones as other', () => {
    expect(analyticsSource('כנס קעקועים')).toBe('other');
  });
});

describe('readInquiry', () => {
  it('a customer who only wrote stopped before asking to book, once the first days passed', () => {
    expect(read()).toMatchObject({ asked: false, quoted: false, reserved: false, booked: false, stop: 'no_request', artist: null, style: null });
    expect(read({ createdAt: daysAgo(1) }).stop).toBe('in_progress');
  });

  it('a confirmed appointment is a booked inquiry with no stop, also after it was cancelled later', () => {
    const booked = read({ requests: [request({ state: 'approved', quoted: true, staffId: 's1' })], appointments: [appointment({ status: 'confirmed', confirmedAt: daysAgo(5) })] });
    expect(booked).toMatchObject({ asked: true, quoted: true, reserved: true, booked: true, stop: null });
    expect(read({ appointments: [appointment({ status: 'cancelled', confirmedAt: daysAgo(5), cancelledBy: 'customer' })] }).booked).toBe(true);
    expect(read({ appointments: [appointment({ status: 'completed' })] }).booked).toBe(true);
  });

  it('an appointment staff made counts as asked and reserved without a request', () => {
    expect(read({ appointments: [appointment()] })).toMatchObject({ asked: true, reserved: true, booked: false, stop: 'in_progress', artist: { staffId: 's1' }, style: null });
  });

  it('a quote is the estimate of a request or the price of an appointment', () => {
    expect(read({ requests: [request({ quoted: true })] }).quoted).toBe(true);
    expect(read({ appointments: [appointment({ quoted: true })] }).quoted).toBe(true);
    expect(read({ requests: [request()] }).quoted).toBe(false);
  });

  it('an open request that went quiet stopped at the stage it is in', () => {
    expect(read({ requests: [request({ state: 'choosing_artist' })] }).stop).toBe('choosing');
    expect(read({ requests: [request({ state: 'collecting_details' })] }).stop).toBe('details');
    expect(read({ requests: [request({ state: 'confirming_slot' })] }).stop).toBe('choosing_slot');
  });

  it('an open request touched in the last days is still on its way', () => {
    expect(read({ requests: [request({ state: 'choosing_slot', updatedAt: daysAgo(1) })] }).stop).toBe('in_progress');
  });

  it('an open request that waits for the estimate or the approval waits for the studio, however long', () => {
    expect(read({ requests: [request({ state: 'awaiting_estimate', updatedAt: daysAgo(9) })] }).stop).toBe('waiting_studio');
    expect(read({ requests: [request({ state: 'awaiting_staff', updatedAt: daysAgo(1) })] }).stop).toBe('waiting_studio');
  });

  it('a dropped request stopped where it was dropped from', () => {
    expect(read({ requests: [request({ state: 'abandoned', droppedFrom: 'collecting_details' })] }).stop).toBe('details');
    expect(read({ requests: [request({ state: 'cancelled', droppedFrom: 'choosing_slot' })] }).stop).toBe('choosing_slot');
    expect(read({ requests: [request({ state: 'abandoned', droppedFrom: 'awaiting_estimate' })] }).stop).toBe('left_waiting');
    expect(read({ requests: [request({ state: 'abandoned', droppedFrom: null })] }).stop).toBe('choosing');
  });

  it('a hold that ran out is a hold stop, any other cancellation before confirming is a cancellation', () => {
    expect(read({ appointments: [appointment({ status: 'cancelled', cancelledBy: 'hold_expired' })] }).stop).toBe('hold');
    expect(read({ appointments: [appointment({ status: 'cancelled', cancelledBy: 'customer' })] }).stop).toBe('cancelled');
  });

  it('a new open request after a cancelled appointment is read as the request', () => {
    const again = read({
      requests: [request({ state: 'approved', createdAt: daysAgo(10) }), request({ state: 'choosing_slot', createdAt: daysAgo(2), updatedAt: daysAgo(1) })],
      appointments: [appointment({ status: 'cancelled', cancelledBy: 'customer' })],
    });
    expect(again.stop).toBe('in_progress');
  });

  it('the artist is the one of the latest request that names one, then of an appointment, then no preference', () => {
    expect(read({ requests: [request({ staffId: 's1', createdAt: daysAgo(9) }), request({ staffId: 's2', createdAt: daysAgo(3) })] }).artist).toEqual({ staffId: 's2' });
    expect(read({ requests: [request({ anyArtist: true })], appointments: [appointment({ staffId: 's3' })] }).artist).toEqual({ staffId: 's3' });
    expect(read({ requests: [request({ anyArtist: true })] }).artist).toEqual({ staffId: null });
    expect(read({ requests: [request()] }).artist).toBeNull();
  });

  it('the style is the one a request carries; a request with none is unspecified', () => {
    expect(read({ requests: [request({ style: 'fine_line', createdAt: daysAgo(9) }), request({ createdAt: daysAgo(3) })] }).style).toBe('fine_line');
    expect(read({ requests: [request()] }).style).toBe('unspecified');
  });
});
