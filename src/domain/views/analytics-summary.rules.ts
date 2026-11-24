import { SOURCE_LABELS } from '../customers/customer-source.rules.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import type { CustomerSource } from '../customers/customer-source.rules.js';
import type { AnalyticsTimeRange } from './analytics-range.rules.js';

export interface SourceBreakdownItem {
  source: CustomerSource;
  label: string;
  count: number;
  percent: number;
  bookedCount: number;
  conversionRate: number;
  revenueIls: number;
  isTopConverting?: boolean;
}

export interface ConversionFunnelStage {
  id: 'leads' | 'quote' | 'booked' | 'completed';
  label: string;
  sublabel: string;
  count: number;
  percentOfTotal: number;
  dropoffCount: number;
  dropoffPercent: number;
}

export interface ArtistStat {
  staffId: string;
  name: string;
  leadsCount: number;
  bookedCount: number;
  conversionRate: number;
  revenueIls: number;
}

export interface TattooStyleStat {
  styleKey: string;
  label: string;
  count: number;
  percent: number;
}

export interface StudioHealthStats {
  avgTimeToBookHours: number;
  cancellationRate: number;
  cancelledAppointmentsCount: number;
  sketchAppointmentsCount: number;
  tattooAppointmentsCount: number;
  humanTakeoverRate: number;
}

export interface AnalyticsSummary {
  timeRange: AnalyticsTimeRange;
  totalLeads: number;
  totalBookedCustomers: number;
  overallConversionRate: number;
  totalRevenueIls: number;
  sourceBreakdown: SourceBreakdownItem[];
  funnel: ConversionFunnelStage[];
  artists: ArtistStat[];
  popularStyles: TattooStyleStat[];
  health: StudioHealthStats;
}

/** What the aggregation reads; the service maps database rows into these. */
export interface AnalyticsCustomer {
  id: string;
  source: string | null;
  createdAt: Date;
}

export interface AnalyticsAppointment {
  id: string;
  customerId: string;
  staffId: string | null;
  status: string;
  kind: AppointmentKind;
  /** Final price, else the quoted maximum, else the minimum; 0 when none. */
  price: number;
  /** Sum of the verified deposit payments (the ledger, not a flag). */
  depositPaid: number;
  description: string;
  createdAt: Date;
}

export interface AnalyticsConversation {
  customerId: string;
  state: string;
  status: string;
  assignedStaffId: string | null;
  tattooInfo: unknown;
}

export interface AnalyticsStaff {
  id: string;
  name: string | null;
}

export const CANONICAL_SOURCES: CustomerSource[] = [
  'instagram',
  'tiktok',
  'website',
  'google',
  'facebook',
  'referral',
  'walk-in',
  'unknown',
];

export const pct = (part: number, whole: number): number =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

export interface Tally {
  leads: number;
  booked: number;
  revenue: number;
}

export const emptyTally = (): Tally => ({ leads: 0, booked: 0, revenue: 0 });

export function sourceBreakdown(
  sources: Map<CustomerSource, Tally>,
  totalLeads: number,
): SourceBreakdownItem[] {
  // The best converter needs at least two leads, so one lucky lead does not win.
  let best = -1;
  let top: CustomerSource | null = null;
  for (const s of CANONICAL_SOURCES) {
    const t = sources.get(s)!;
    if (t.leads < 2) continue;
    const rate = pct(t.booked, t.leads);
    if (rate > best) {
      best = rate;
      top = s;
    }
  }
  return CANONICAL_SOURCES.map((s): SourceBreakdownItem => {
    const t = sources.get(s)!;
    return {
      source: s,
      label: SOURCE_LABELS[s] || s,
      count: t.leads,
      percent: pct(t.leads, totalLeads),
      bookedCount: t.booked,
      conversionRate: pct(t.booked, t.leads),
      revenueIls: t.revenue,
      isTopConverting: s === top && best > 0,
    };
  })
    .filter(
      (s) =>
        s.count > 0 || ['instagram', 'tiktok', 'website'].includes(s.source),
    )
    .sort((a, b) => b.count - a.count);
}

export function funnel(
  leads: number,
  quotes: number,
  booked: number,
  completed: number,
): ConversionFunnelStage[] {
  const preQuote = Math.max(0, leads - quotes);
  const postQuote = Math.max(0, quotes - booked);
  const apptDrop = Math.max(0, booked - completed);
  return [
    {
      id: 'leads',
      label: 'פניות ראשונות',
      sublabel: 'לידים שנכנסו למערכת',
      count: leads,
      percentOfTotal: 100,
      dropoffCount: preQuote,
      dropoffPercent: pct(preQuote, leads),
    },
    {
      id: 'quote',
      label: 'הצעת מחיר',
      sublabel: 'הבשילו למתן הערכת מחיר',
      count: quotes,
      percentOfTotal: pct(quotes, leads),
      dropoffCount: postQuote,
      dropoffPercent: pct(postQuote, quotes),
    },
    {
      id: 'booked',
      label: 'תור שוריין ומקדמה',
      sublabel: 'מועד ננעל ביומן ושולמה מקדמה',
      count: booked,
      percentOfTotal: pct(booked, leads),
      dropoffCount: apptDrop,
      dropoffPercent: pct(apptDrop, booked),
    },
    {
      id: 'completed',
      label: 'תורים שבוצעו',
      sublabel: 'סשנים שהסתיימו בהצלחה',
      count: completed,
      percentOfTotal: pct(completed, leads),
      dropoffCount: 0,
      dropoffPercent: 0,
    },
  ];
}

export function artistStats(
  staff: Map<string, Tally & { name: string }>,
): ArtistStat[] {
  return [...staff.entries()]
    .filter(([, s]) => s.leads > 0 || s.booked > 0 || s.revenue > 0)
    .map(([staffId, s]) => ({
      staffId,
      name: s.name,
      leadsCount: s.leads,
      bookedCount: s.booked,
      conversionRate: pct(s.booked, s.leads),
      revenueIls: s.revenue,
    }))
    .sort(
      (a, b) => b.bookedCount - a.bookedCount || b.leadsCount - a.leadsCount,
    );
}

export function popularStyles(
  styles: Map<string, { label: string; count: number }>,
): TattooStyleStat[] {
  const total = [...styles.values()].reduce((acc, s) => acc + s.count, 0);
  return [...styles.entries()]
    .map(([styleKey, s]) => ({
      styleKey,
      label: s.label,
      count: s.count,
      percent: pct(s.count, total),
    }))
    .sort((a, b) => b.count - a.count);
}
