import type { CustomerSource } from '../../domain/customers/customer-source.rules.js';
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
  type: string;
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
