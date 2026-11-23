import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { readTool, type AssistantToolSet } from '../assistant-tool.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

@Injectable()
export class AnalyticsAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(private readonly prisma: PrismaService) {}

  build() {
    return {
      get_business_summary: readTool(
        'מציג סיכום עסקי לטווח תאריכים: הכנסות בפועל מול לחיוב, מספר תורים לפי סטטוס, ואחוז אי-הגעות.',
        z.object({ fromDate: ymd, toDate: ymd }),
        async ({ fromDate, toDate }) => {
          const from = new Date(`${fromDate}T00:00:00`);
          const to = new Date(`${toDate}T23:59:59`);
          const [appointments, payments, deposits] = await Promise.all([
            this.prisma.appointment.findMany({
              where: { startTime: { gte: from, lte: to } },
              select: { status: true, finalPrice: true },
            }),
            this.prisma.payment.findMany({
              where: { status: 'verified', receivedAt: { gte: from, lte: to } },
              select: { kind: true, amount: true },
            }),
            // The deposit comes from the ledger: there is no `deposit_paid` flag any more.
            this.prisma.payment.aggregate({
              where: {
                kind: 'deposit',
                status: 'verified',
                appointment: { startTime: { gte: from, lte: to } },
              },
              _sum: { amount: true },
            }),
          ]);

          const countsByStatus: Record<string, number> = {};
          let billedRevenueIls = 0;
          for (const item of appointments) {
            countsByStatus[item.status] =
              (countsByStatus[item.status] || 0) + 1;
            if (item.status === 'completed' && item.finalPrice)
              billedRevenueIls += item.finalPrice;
          }
          const collectedRevenueIls = payments.reduce(
            (sum, p) => sum + (p.kind === 'refund' ? -p.amount : p.amount),
            0,
          );
          const resolved =
            (countsByStatus.completed || 0) + (countsByStatus.no_show || 0);
          const noShowRatePercent =
            resolved > 0
              ? Math.round(((countsByStatus.no_show || 0) / resolved) * 100)
              : 0;

          return {
            status: 'success',
            message: `סיכום עסקי מ-${fromDate} עד ${toDate}.`,
            data: {
              totalAppointments: appointments.length,
              countsByStatus,
              depositRevenueIls: deposits._sum.amount ?? 0,
              collectedRevenueIls,
              billedRevenueIls,
              noShowRatePercent,
            },
          };
        },
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(new Error(`Unknown analytics action: ${toolName}`));
  }
}
