import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const analyticsQuerySchema = z.object({
  timeRange: z.enum(['30d', 'this_month', 'last_month', 'all']).default('30d'),
});
export class AnalyticsQueryDto extends createZodDto(analyticsQuerySchema) {}

const percent = z.number().int();
const label = z.string();

export const analyticsSummarySchema = z.object({
  timeRange: z.enum(['30d', 'this_month', 'last_month', 'all']),
  totalLeads: z.number().int(),
  totalBookedCustomers: z.number().int(),
  overallConversionRate: percent,
  totalRevenueIls: z.number(),
  sourceBreakdown: z.array(
    z.object({
      source: z.string(),
      label,
      count: z.number().int(),
      percent,
      bookedCount: z.number().int(),
      conversionRate: percent,
      revenueIls: z.number(),
      isTopConverting: z.boolean().optional(),
    }),
  ),
  funnel: z.array(
    z.object({
      id: z.enum(['leads', 'quote', 'booked', 'completed']),
      label,
      sublabel: z.string(),
      count: z.number().int(),
      percentOfTotal: percent,
      dropoffCount: z.number().int(),
      dropoffPercent: percent,
    }),
  ),
  artists: z.array(
    z.object({
      staffId: z.string(),
      name: z.string(),
      leadsCount: z.number().int(),
      bookedCount: z.number().int(),
      conversionRate: percent,
      revenueIls: z.number(),
    }),
  ),
  popularStyles: z.array(
    z.object({ styleKey: z.string(), label, count: z.number().int(), percent }),
  ),
  health: z.object({
    avgTimeToBookHours: z.number().int(),
    cancellationRate: percent,
    cancelledAppointmentsCount: z.number().int(),
    sketchAppointmentsCount: z.number().int(),
    tattooAppointmentsCount: z.number().int(),
    humanTakeoverRate: percent,
  }),
});
export class AnalyticsSummaryDto extends createZodDto(analyticsSummarySchema) {}
