import type { CustomerSource } from '../../domain/customers/customer-source.rules.js';
import {
  getEndDateForRange,
  getStartDateForRange,
  type AnalyticsTimeRange,
} from './analytics-range.js';
import {
  CANONICAL_SOURCES,
  artistStats,
  emptyTally,
  funnel,
  pct,
  popularStyles,
  sourceBreakdown,
  type Tally,
} from './analytics-summary.rules.js';
import { detectTattooStyle } from './tattoo-styles.js';
import type {
  AnalyticsAppointment,
  AnalyticsConversation,
  AnalyticsCustomer,
  AnalyticsStaff,
  AnalyticsSummary,
} from './analytics.types.js';

/** Conversation states that mean a price was (or is about to be) quoted. */
const POST_INFO_STATES = new Set([
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAIT_FINAL_CONFIRMATION',
  'AWAITING_APPOINTMENT',
  'PROJECT_IN_PROGRESS',
  'AWAIT_NPS_SCORE',
  'COMPLETED',
]);

export interface AnalyticsInput {
  timeRange: AnalyticsTimeRange;
  customers: AnalyticsCustomer[];
  appointments: AnalyticsAppointment[];
  conversations: AnalyticsConversation[];
  staff: AnalyticsStaff[];
  /** Admins see the whole studio, an artist only their own appointments. */
  scopeStaffId: string | null;
  now?: Date;
}

/** Old CRM source spellings fold into the canonical set. */
function canonicalSource(raw: string | null): CustomerSource {
  let source = (raw || 'unknown').toLowerCase().trim();
  if (source === 'whatsapp') source = 'unknown';
  if (source === 'google_form') source = 'website';
  return CANONICAL_SOURCES.includes(source as CustomerSource)
    ? (source as CustomerSource)
    : 'unknown';
}

/** The studio dashboard numbers (ported from `analytics-core.server.ts`; the maths is unchanged). */
export function buildStudioAnalytics(input: AnalyticsInput): AnalyticsSummary {
  const now = input.now ?? new Date();
  const start = getStartDateForRange(input.timeRange, now);
  const end = getEndDateForRange(input.timeRange, now);
  const customers = input.customers.filter(
    (c) => !(start && c.createdAt < start) && !(end && c.createdAt > end),
  );
  const customerIds = new Set(customers.map((c) => c.id));

  const apptsByCustomer = new Map<string, AnalyticsAppointment[]>();
  let periodAppointments = 0;
  let cancelled = 0;
  let sketches = 0;
  let tattoos = 0;
  for (const appt of input.appointments) {
    if (input.scopeStaffId && appt.staffId !== input.scopeStaffId) continue;
    if (!customerIds.has(appt.customerId)) continue;
    periodAppointments++;
    if (appt.status === 'cancelled') cancelled++;
    if (appt.type === 'sketch') sketches++;
    else tattoos++;
    const list = apptsByCustomer.get(appt.customerId) ?? [];
    list.push(appt);
    apptsByCustomer.set(appt.customerId, list);
  }

  // One conversation per customer in the new schema; the old "first wins" rule is kept.
  const convByCustomer = new Map<string, AnalyticsConversation>();
  let takeovers = 0;
  for (const conv of input.conversations) {
    if (
      !customerIds.has(conv.customerId) ||
      convByCustomer.has(conv.customerId)
    )
      continue;
    if (conv.status === 'escalated' || conv.status === 'staff_handling')
      takeovers++;
    convByCustomer.set(conv.customerId, conv);
  }

  const sources = new Map<CustomerSource, Tally>(
    CANONICAL_SOURCES.map((s) => [s, emptyTally()]),
  );
  const staffTally = new Map<string, Tally & { name: string }>(
    input.staff.map((s) => [
      s.id,
      { ...emptyTally(), name: s.name || 'מקעקע/ת' },
    ]),
  );
  const styles = new Map<string, { label: string; count: number }>();
  const countStyle = (text: string): void => {
    const detected = detectTattooStyle(text);
    const existing = styles.get(detected.key);
    if (existing) existing.count++;
    else styles.set(detected.key, { label: detected.label, count: 1 });
  };

  let totalRevenue = 0;
  let booked = 0;
  let quotes = 0;
  let completed = 0;
  let hoursToBook = 0;
  let hoursToBookCount = 0;

  for (const cust of customers) {
    const source = sources.get(canonicalSource(cust.source))!;
    source.leads++;
    const conv = convByCustomer.get(cust.id);
    const appts = apptsByCustomer.get(cust.id) ?? [];

    const staffId = conv?.assignedStaffId || appts[0]?.staffId || null;
    const staffEntry = staffId ? staffTally.get(staffId) : undefined;
    if (staffEntry) staffEntry.leads++;

    if (
      (conv && POST_INFO_STATES.has(conv.state)) ||
      appts.some((a) => a.price > 0)
    )
      quotes++;

    const confirmed = appts.find(
      (a) => a.status === 'confirmed' || a.status === 'completed',
    );
    if (confirmed) {
      booked++;
      source.booked++;
      if (staffEntry) staffEntry.booked++;
      const diff = confirmed.createdAt.getTime() - cust.createdAt.getTime();
      if (diff >= 0) {
        hoursToBook += diff / 3_600_000;
        hoursToBookCount++;
      }
    }
    if (appts.some((a) => a.status === 'completed')) completed++;

    for (const a of appts) {
      const owner = a.staffId ? staffTally.get(a.staffId) : undefined;
      let revenue = 0;
      if (a.status === 'completed')
        revenue = a.price > 0 ? a.price : a.depositPaid;
      else if (a.status === 'confirmed' && a.depositPaid > 0)
        revenue = a.depositPaid;
      source.revenue += revenue;
      totalRevenue += revenue;
      if (owner) owner.revenue += revenue;
      if (a.description) countStyle(a.description);
    }

    const info = conv?.tattooInfo as
      { designDescription?: unknown } | null | undefined;
    if (appts.length === 0 && info?.designDescription)
      countStyle(String(info.designDescription));
  }

  const totalLeads = customers.length;
  return {
    timeRange: input.timeRange,
    totalLeads,
    totalBookedCustomers: booked,
    overallConversionRate: pct(booked, totalLeads),
    totalRevenueIls: totalRevenue,
    sourceBreakdown: sourceBreakdown(sources, totalLeads),
    funnel: funnel(totalLeads, quotes, booked, completed),
    artists: artistStats(staffTally),
    popularStyles: popularStyles(styles),
    health: {
      avgTimeToBookHours:
        hoursToBookCount > 0 ? Math.round(hoursToBook / hoursToBookCount) : 0,
      cancellationRate: pct(cancelled, periodAppointments),
      cancelledAppointmentsCount: cancelled,
      sketchAppointmentsCount: sketches,
      tattooAppointmentsCount: tattoos,
      humanTakeoverRate: pct(takeovers, customers.length),
    },
  };
}
