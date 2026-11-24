import { Injectable } from '@nestjs/common';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { AnalyticsTimeRange } from './analytics-range.rules.js';
import { buildStudioAnalytics } from './analytics.rules.js';
import type { AnalyticsSummary } from './analytics-summary.rules.js';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads the studio's rows and hands them to the pure aggregation. The deposit comes from the ledger. */
  async studio(
    actor: AuthUser,
    timeRange: AnalyticsTimeRange,
  ): Promise<AnalyticsSummary> {
    const [customers, appointments, conversations, staff, deposits] =
      await Promise.all([
        this.prisma.customer.findMany({
          select: { id: true, source: true, createdAt: true },
        }),
        this.prisma.appointment.findMany({
          select: {
            id: true,
            customerId: true,
            staffId: true,
            status: true,
            kind: true,
            finalPrice: true,
            priceMax: true,
            priceMin: true,
            tattooDescription: true,
            createdAt: true,
          },
        }),
        this.prisma.conversation.findMany({
          select: {
            customerId: true,
            state: true,
            status: true,
            assignedStaffId: true,
            tattooInfo: true,
          },
        }),
        this.prisma.staff.findMany({
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.payment.groupBy({
          by: ['appointmentId'],
          where: {
            kind: 'deposit',
            status: 'verified',
            appointmentId: { not: null },
          },
          _sum: { amount: true },
        }),
      ]);
    const depositByAppointment = new Map(
      deposits.map((d) => [d.appointmentId, d._sum.amount ?? 0]),
    );
    return buildStudioAnalytics({
      timeRange,
      customers,
      conversations,
      staff,
      scopeStaffId: isAdminRole(actor.role) ? null : actor.id,
      appointments: appointments.map((a) => ({
        id: a.id,
        customerId: a.customerId,
        staffId: a.staffId,
        status: a.status,
        kind: a.kind,
        price: a.finalPrice || a.priceMax || a.priceMin || 0,
        depositPaid: depositByAppointment.get(a.id) ?? 0,
        description: a.tattooDescription ?? '',
        createdAt: a.createdAt,
      })),
    });
  }
}
