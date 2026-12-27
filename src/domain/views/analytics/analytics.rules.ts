import { TATTOO_STYLES, type TattooStyle } from '../../booking-requests/booking-requests.rules.js';
import { ANALYTICS_SOURCES, STOP_POINTS, type AnalyticsSource, type InquiryReading, type StopPoint } from './inquiry.rules.js';

// BC-103: the six answers of the analytics screen, summed over the inquiries of a period.

export const ANALYTICS_PERIODS = ['30d', '90d', '365d'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS: Record<AnalyticsPeriod, number> = { '30d': 30, '90d': 90, '365d': 365 };

/** The last N days up to now: a rolling window, so it needs no timezone. */
export function periodRange(period: AnalyticsPeriod, now: Date): { from: Date; to: Date; days: number } {
  const days = PERIOD_DAYS[period];
  return { from: new Date(now.getTime() - days * DAY_MS), to: now, days };
}

/** A source with fewer inquiries says nothing about how well it converts: one customer would decide it. */
export const MIN_INQUIRIES_FOR_BEST_SOURCE = 5;

export interface Tally {
  inquiries: number;
  booked: number;
}

export interface AnalyticsSummary {
  inquiries: number;
  journey: { asked: number; quoted: number; reserved: number; booked: number };
  /** Most inquiries first; `other` and `unknown` last. */
  sources: Array<Tally & { source: AnalyticsSource }>;
  /** The known source that turns most of its inquiries into appointments; null when no source has enough inquiries or none booked. */
  bestSource: (Tally & { source: AnalyticsSource }) | null;
  /** Where the inquiries without a confirmed appointment stand: the stops by size, then `waiting_studio` and `in_progress`. */
  stops: Array<{ stop: StopPoint; count: number }>;
  /** `staffId` null: any artist was fine. Listed last. */
  artists: Array<Tally & { staffId: string | null }>;
  /** `unspecified` last. */
  styles: Array<{ style: TattooStyle | 'unspecified'; inquiries: number }>;
}

const NOT_STOPPED: StopPoint[] = ['waiting_studio', 'in_progress'];

function tallyBy<K>(readings: InquiryReading[], keyOf: (r: InquiryReading) => K | undefined): Map<K, Tally> {
  const out = new Map<K, Tally>();
  for (const r of readings) {
    const key = keyOf(r);
    if (key === undefined) continue;
    const t = out.get(key) ?? { inquiries: 0, booked: 0 };
    t.inquiries += 1;
    if (r.booked) t.booked += 1;
    out.set(key, t);
  }
  return out;
}

/** Bigger first, equal ones in the order of `listed` (so the answer never depends on the order of the rows); the keys in `last` after the rest. */
function ranked<K, T extends { inquiries: number }>(rows: Array<T & { key: K }>, last: K[], listed: readonly K[] = []): Array<T & { key: K }> {
  const tail = (k: K) => last.indexOf(k);
  return [...rows].sort((a, b) => tail(a.key) - tail(b.key) || b.inquiries - a.inquiries || listed.indexOf(a.key) - listed.indexOf(b.key) || String(a.key).localeCompare(String(b.key)));
}

export function summarize(readings: InquiryReading[]): AnalyticsSummary {
  const count = (is: (r: InquiryReading) => boolean) => readings.filter(is).length;

  const sources = ranked(
    [...tallyBy(readings, (r) => r.source)].map(([key, t]) => ({ key, ...t })),
    ['other', 'unknown'],
    ANALYTICS_SOURCES,
  ).map(({ key, ...t }) => ({ source: key, ...t }));

  const rate = (t: Tally) => t.booked / t.inquiries;
  const best = sources
    .filter((s) => s.source !== 'unknown' && s.source !== 'other' && s.inquiries >= MIN_INQUIRIES_FOR_BEST_SOURCE && s.booked > 0)
    .sort((a, b) => rate(b) - rate(a) || b.inquiries - a.inquiries)[0];

  const stopCounts = new Map<StopPoint, number>();
  for (const r of readings) if (r.stop) stopCounts.set(r.stop, (stopCounts.get(r.stop) ?? 0) + 1);
  const stops = [...stopCounts]
    .map(([stop, n]) => ({ stop, count: n }))
    .sort((a, b) => NOT_STOPPED.indexOf(a.stop) - NOT_STOPPED.indexOf(b.stop) || b.count - a.count || STOP_POINTS.indexOf(a.stop) - STOP_POINTS.indexOf(b.stop));

  const artists = ranked(
    [...tallyBy(readings, (r) => (r.artist ? (r.artist.staffId ?? '') : undefined))].map(([key, t]) => ({ key, ...t })),
    [''],
  ).map(({ key, ...t }) => ({ staffId: key || null, ...t }));

  const styles = ranked(
    [...tallyBy(readings, (r) => r.style ?? undefined)].map(([key, t]) => ({ key, inquiries: t.inquiries })),
    ['unspecified'],
    TATTOO_STYLES,
  ).map(({ key, inquiries }) => ({ style: key, inquiries }));

  return {
    inquiries: readings.length,
    journey: { asked: count((r) => r.asked), quoted: count((r) => r.quoted), reserved: count((r) => r.reserved), booked: count((r) => r.booked) },
    sources,
    bestSource: best ?? null,
    stops,
    artists,
    styles,
  };
}
