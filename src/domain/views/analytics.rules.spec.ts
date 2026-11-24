import { buildStudioAnalytics } from './analytics.rules.js';
import {
  getEndDateForRange,
  getStartDateForRange,
} from './analytics-range.rules.js';

const d = (iso: string) => new Date(iso);

describe('buildStudioAnalytics (ported from analytics.test.ts)', () => {
  it('aggregates leads, sources, bookings, revenue, funnel, artists, styles, and health', () => {
    const result = buildStudioAnalytics({
      timeRange: 'all',
      scopeStaffId: null,
      staff: [
        { id: 's1', name: 'Alon Tattoo' },
        { id: 's2', name: 'Maya Art' },
      ],
      customers: [
        { id: 'c1', source: 'instagram', createdAt: d('2026-03-10T10:00:00Z') },
        { id: 'c2', source: 'instagram', createdAt: d('2026-03-12T10:00:00Z') },
        { id: 'c3', source: 'tiktok', createdAt: d('2026-03-15T10:00:00Z') },
        { id: 'c4', source: 'referral', createdAt: d('2026-03-18T10:00:00Z') },
        { id: 'c5', source: 'website', createdAt: d('2026-03-20T10:00:00Z') },
      ],
      conversations: [
        {
          customerId: 'c1',
          assignedStaffId: 's1',
          state: 'AWAITING_APPOINTMENT',
          status: 'bot_active',
          tattooInfo: null,
        },
        {
          customerId: 'c2',
          assignedStaffId: 's1',
          state: 'AWAIT_PRICE_OFFER',
          status: 'bot_active',
          tattooInfo: null,
        },
        {
          customerId: 'c3',
          assignedStaffId: 's2',
          state: 'COLLECTING_INFO',
          status: 'bot_active',
          tattooInfo: null,
        },
        {
          customerId: 'c4',
          assignedStaffId: 's2',
          state: 'COMPLETED',
          status: 'bot_active',
          tattooInfo: null,
        },
        {
          customerId: 'c5',
          assignedStaffId: null,
          state: 'NEW',
          status: 'bot_active',
          tattooInfo: null,
        },
      ],
      appointments: [
        {
          id: 'a1',
          customerId: 'c1',
          staffId: 's1',
          status: 'confirmed',
          kind: 'session',
          price: 800,
          depositPaid: 200,
          description: 'קעקוע אריה מיקרו-ריאליזם',
          createdAt: d('2026-03-10T12:00:00Z'),
        },
        {
          id: 'a2',
          customerId: 'c4',
          staffId: 's2',
          status: 'completed',
          kind: 'session',
          price: 600,
          depositPaid: 150,
          description: 'סנונית אולד סקול',
          createdAt: d('2026-03-18T14:00:00Z'),
        },
      ],
    });

    expect(result.totalLeads).toBe(5);
    expect(result.totalBookedCustomers).toBe(2);
    expect(result.overallConversionRate).toBe(40);
    // c1's deposit 200 (confirmed) + c4's completed price 600
    expect(result.totalRevenueIls).toBe(800);

    const ig = result.sourceBreakdown.find((s) => s.source === 'instagram');
    expect(ig).toMatchObject({ count: 2, bookedCount: 1, conversionRate: 50 });

    expect(result.funnel.map((f) => f.id)).toEqual([
      'leads',
      'quote',
      'booked',
      'completed',
    ]);
    expect(result.funnel[0]).toMatchObject({ count: 5, dropoffCount: 2 });
    expect(result.funnel[1]?.count).toBe(3);

    const alon = result.artists.find((a) => a.staffId === 's1');
    expect(alon).toMatchObject({ bookedCount: 1, revenueIls: 200 });

    expect(
      result.popularStyles.find((s) => s.styleKey === 'realism')?.count,
    ).toBe(1);
    expect(result.health).toMatchObject({
      cancellationRate: 0,
      tattooAppointmentsCount: 2,
    });
    expect(result.health.avgTimeToBookHours).toBeGreaterThanOrEqual(0);
  });

  it('handles empty data without division by zero', () => {
    const result = buildStudioAnalytics({
      timeRange: 'all',
      scopeStaffId: null,
      staff: [],
      customers: [],
      conversations: [],
      appointments: [],
    });
    expect(result).toMatchObject({
      totalLeads: 0,
      totalBookedCustomers: 0,
      overallConversionRate: 0,
      totalRevenueIls: 0,
    });
    expect(result.funnel[0]?.count).toBe(0);
    expect(result.health.cancellationRate).toBe(0);
  });

  it('folds old source spellings and counts a quote only on priced appointments or post-info states', () => {
    const result = buildStudioAnalytics({
      timeRange: 'all',
      scopeStaffId: null,
      staff: [],
      customers: [
        { id: 'a', source: 'whatsapp', createdAt: d('2026-03-10T10:00:00Z') },
        {
          id: 'b',
          source: 'google_form',
          createdAt: d('2026-03-10T10:00:00Z'),
        },
        { id: 'c', source: 'WeirdThing', createdAt: d('2026-03-10T10:00:00Z') },
      ],
      conversations: [],
      appointments: [
        {
          id: 'x',
          customerId: 'c',
          staffId: null,
          status: 'pending',
          kind: 'session',
          price: 300,
          depositPaid: 0,
          description: '',
          createdAt: d('2026-03-10T11:00:00Z'),
        },
      ],
    });
    expect(
      result.sourceBreakdown.find((s) => s.source === 'unknown')?.count,
    ).toBe(2);
    expect(
      result.sourceBreakdown.find((s) => s.source === 'website')?.count,
    ).toBe(1);
    expect(result.funnel[1]?.count).toBe(1);
  });

  it('scopes appointments to one artist, counts cancellations and takeovers, uses the conversation description as a style fallback', () => {
    const result = buildStudioAnalytics({
      timeRange: 'all',
      scopeStaffId: 's1',
      staff: [{ id: 's1', name: null }],
      customers: [
        { id: 'c1', source: 'instagram', createdAt: d('2026-03-10T10:00:00Z') },
        { id: 'c2', source: 'instagram', createdAt: d('2026-03-10T10:00:00Z') },
      ],
      conversations: [
        {
          customerId: 'c1',
          assignedStaffId: 's1',
          state: 'NEW',
          status: 'staff_handling',
          tattooInfo: { designDescription: 'כיתוב על הצלע' },
        },
        {
          customerId: 'c2',
          assignedStaffId: null,
          state: 'NEW',
          status: 'escalated',
          tattooInfo: null,
        },
      ],
      appointments: [
        {
          id: 'p1',
          customerId: 'c1',
          staffId: 's1',
          status: 'cancelled',
          kind: 'consultation',
          price: 0,
          depositPaid: 0,
          description: '',
          createdAt: d('2026-03-11T10:00:00Z'),
        },
        {
          id: 'p2',
          customerId: 'c2',
          staffId: 's2',
          status: 'confirmed',
          kind: 'session',
          price: 500,
          depositPaid: 100,
          description: '',
          createdAt: d('2026-03-11T10:00:00Z'),
        },
      ],
    });
    // p2 belongs to another artist and is out of scope
    expect(result.health).toMatchObject({
      cancelledAppointmentsCount: 1,
      cancellationRate: 100,
      sketchAppointmentsCount: 1,
      tattooAppointmentsCount: 0,
      humanTakeoverRate: 100,
    });
    expect(result.totalBookedCustomers).toBe(0);
    // c1 has an appointment (no description), so no fallback style; c2 has neither
    expect(result.popularStyles).toEqual([]);
    expect(result.artists[0]?.name).toBe('מקעקע/ת');
  });

  it('filters customers by the range by creation date', () => {
    const now = d('2026-06-15T12:00:00');
    const input = {
      scopeStaffId: null,
      staff: [],
      conversations: [],
      appointments: [],
      now,
      customers: [
        { id: 'old', source: null, createdAt: d('2026-04-01T10:00:00') },
        { id: 'may', source: null, createdAt: d('2026-05-10T10:00:00') },
        { id: 'jun', source: null, createdAt: d('2026-06-02T10:00:00') },
      ],
    };
    expect(
      buildStudioAnalytics({ ...input, timeRange: 'this_month' }).totalLeads,
    ).toBe(1);
    expect(
      buildStudioAnalytics({ ...input, timeRange: 'last_month' }).totalLeads,
    ).toBe(1);
    expect(
      buildStudioAnalytics({ ...input, timeRange: '30d' }).totalLeads,
    ).toBe(1);
    expect(
      buildStudioAnalytics({ ...input, timeRange: 'all' }).totalLeads,
    ).toBe(3);
  });
});

describe('range bounds', () => {
  const now = d('2026-06-15T12:00:00');
  it('only last_month has an end', () => {
    expect(getEndDateForRange('last_month', now)?.getMonth()).toBe(4);
    expect(getEndDateForRange('this_month', now)).toBeNull();
    expect(getStartDateForRange('all', now)).toBeNull();
    expect(getStartDateForRange('this_month', now)?.getDate()).toBe(1);
  });
});
