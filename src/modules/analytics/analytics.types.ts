import type { AppointmentKind } from '../../generated/prisma/enums.js';
import type { CustomerSource } from '../customers/customer-source.js';
import type { AnalyticsTimeRange } from './analytics-range.js';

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
  /** The quoted price (final, else maximum, else minimum; 0 when none): the funnel only, never revenue. */
  price: number;
  /** Money received for it: verified ledger payments net of refunds. */
  collected: number;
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
