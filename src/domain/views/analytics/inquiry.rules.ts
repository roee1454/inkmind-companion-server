import type { TattooStyle } from '../../booking-requests/booking-requests.rules.js';
import { isPlaceholderSource, SAID_SOURCES } from '../../customers/intake/source.rules.js';

// BC-103. An inquiry is a customer in their first weeks: what the analytics say about one of them.

/** `other`: a source staff typed that is none of the known ones. `unknown`: nobody knows yet. */
export const ANALYTICS_SOURCES = [...SAID_SOURCES, 'other', 'unknown'] as const;
export type AnalyticsSource = (typeof ANALYTICS_SOURCES)[number];

/**
 * Where an inquiry that has no confirmed appointment stands. The first six are where it stopped;
 * `waiting_studio` waits for the artist's estimate or for staff to approve the slot; `in_progress` is still moving.
 */
export const STOP_POINTS = ['no_request', 'choosing', 'details', 'choosing_slot', 'left_waiting', 'hold', 'cancelled', 'waiting_studio', 'in_progress'] as const;
export type StopPoint = (typeof STOP_POINTS)[number];

/** A customer silent for less than this is still on their way, not stopped. */
export const IN_PROGRESS_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const FINAL = new Set(['approved', 'cancelled', 'abandoned']);
const WAITS_FOR_STUDIO = new Set(['awaiting_estimate', 'awaiting_staff']);

export interface InquiryRequest {
  state: string;
  /** The state an abandoned or cancelled request was dropped from; null when it is unknown or the request is open. */
  droppedFrom: string | null;
  staffId: string | null;
  anyArtist: boolean;
  style: TattooStyle | null;
  /** The artist gave an estimate. */
  quoted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface InquiryAppointment {
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
  staffId: string | null;
  confirmedAt: Date | null;
  cancelledBy: string | null;
  /** A price was set or sent. */
  quoted: boolean;
  createdAt: Date;
}

export interface Inquiry {
  createdAt: Date;
  source: string | null;
  requests: InquiryRequest[];
  appointments: InquiryAppointment[];
}

export interface InquiryReading {
  source: AnalyticsSource;
  /** Asked to book: a booking request, or an appointment staff made for them. */
  asked: boolean;
  quoted: boolean;
  /** A slot was held for them, whatever became of it. */
  reserved: boolean;
  /** An appointment of theirs was confirmed. */
  booked: boolean;
  /** Null for a booked inquiry. */
  stop: StopPoint | null;
  /** The artist they asked for or were given; `staffId` null when any artist was fine. Null before an artist came up. */
  artist: { staffId: string | null } | null;
  /** Null for an inquiry that never asked to book. */
  style: TattooStyle | 'unspecified' | null;
}

export function analyticsSource(stored: string | null): AnalyticsSource {
  if (isPlaceholderSource(stored)) return 'unknown';
  const known = SAID_SOURCES.find((s) => s === stored);
  return known ?? 'other';
}

const byCreated = (a: { createdAt: Date }, b: { createdAt: Date }) => a.createdAt.getTime() - b.createdAt.getTime();

function wasConfirmed(a: InquiryAppointment): boolean {
  return a.confirmedAt !== null || a.status === 'confirmed' || a.status === 'completed' || a.status === 'no_show';
}

function stageOf(state: string | null): StopPoint {
  if (state && WAITS_FOR_STUDIO.has(state)) return 'left_waiting';
  if (state === 'collecting_details') return 'details';
  if (state === 'choosing_slot' || state === 'confirming_slot') return 'choosing_slot';
  return 'choosing';
}

function stopOf(inquiry: Inquiry, requests: InquiryRequest[], appointments: InquiryAppointment[], now: Date): StopPoint {
  const recent = (at: Date) => now.getTime() - at.getTime() < IN_PROGRESS_DAYS * DAY_MS;
  // A held slot waits for the form and the deposit until the hold runs out.
  if (appointments.some((a) => a.status === 'pending')) return 'in_progress';
  const open = requests.findLast((r) => !FINAL.has(r.state));
  if (open) {
    if (WAITS_FOR_STUDIO.has(open.state)) return 'waiting_studio';
    return recent(open.updatedAt) ? 'in_progress' : stageOf(open.state);
  }
  if (appointments.length) return appointments.some((a) => a.cancelledBy === 'hold_expired') ? 'hold' : 'cancelled';
  const last = requests.at(-1);
  if (last) return stageOf(last.droppedFrom);
  return recent(inquiry.createdAt) ? 'in_progress' : 'no_request';
}

export function readInquiry(inquiry: Inquiry, now: Date): InquiryReading {
  const requests = [...inquiry.requests].sort(byCreated);
  const appointments = [...inquiry.appointments].sort(byCreated);
  const booked = appointments.some(wasConfirmed);
  const named = requests.findLast((r) => r.staffId)?.staffId ?? appointments.findLast((a) => a.staffId)?.staffId ?? null;
  return {
    source: analyticsSource(inquiry.source),
    asked: requests.length + appointments.length > 0,
    quoted: requests.some((r) => r.quoted) || appointments.some((a) => a.quoted),
    reserved: appointments.length > 0,
    booked,
    stop: booked ? null : stopOf(inquiry, requests, appointments, now),
    artist: named ? { staffId: named } : requests.some((r) => r.anyArtist) ? { staffId: null } : null,
    style: requests.findLast((r) => r.style)?.style ?? (requests.length ? 'unspecified' : null),
  };
}
