import { Injectable } from '@nestjs/common';
import { isAdminRole, type AuthUser } from '../../common/auth/auth-user.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import {
  collectedTotal,
  type RevenuePayment,
} from '../payments/revenue.rules.js';
import type { AnalyticsTimeRange } from './analytics-range.js';
import { buildStudioAnalytics } from './analytics.rules.js';
import type { AnalyticsSummary } from './analytics.types.js';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads the studio's rows and hands them to the pure aggregation. Revenue is what the ledger collected (`payments/revenue.rules.ts`). */
  async studio(
    actor: AuthUser,
    timeRange: AnalyticsTimeRange,
  ): Promise<AnalyticsSummary> {
    const [customers, appointments, conversations, staff, payments] =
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
        this.prisma.payment.findMany({
          where: { status: 'verified', appointmentId: { not: null } },
          select: {
            appointmentId: true,
            kind: true,
            amount: true,
            status: true,
          },
        }),
      ]);
    const paymentsByAppointment = new Map<string, RevenuePayment[]>();
    for (const p of payments) {
      const list = paymentsByAppointment.get(p.appointmentId!) ?? [];
      list.push(p);
      paymentsByAppointment.set(p.appointmentId!, list);
    }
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
        collected: collectedTotal(paymentsByAppointment.get(a.id) ?? []),
        description: a.tattooDescription ?? '',
        createdAt: a.createdAt,
      })),
    });
  }
}
