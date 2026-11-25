import { Injectable } from '@nestjs/common';
import type {
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { dayRange } from '../agent/tool.rules.js';
import {
  summarizeBusiness,
  type BusinessSummary,
} from './business-summary.rules.js';

/** What the money tools read: the payments ledger and the business totals of a date range. */
@Injectable()
export class AssistantMoneyReads {
  constructor(private readonly prisma: PrismaService) {}

  /** Ledger rows, newest first; a filter left out matches everything. */
  ledger(filter: {
    fromDate?: string;
    toDate?: string;
    kind?: PaymentKind;
    method?: PaymentMethod;
    status?: PaymentStatus;
  }) {
    return this.prisma.payment.findMany({
      where: {
        status: filter.status,
        kind: filter.kind,
        method: filter.method,
        receivedAt: dayRange(filter.fromDate, filter.toDate),
      },
      include: { project: { include: { customer: true } } },
      orderBy: { receivedAt: { sort: 'desc', nulls: 'last' } },
    });
  }

  async businessSummary(
    fromDate: string,
    toDate: string,
  ): Promise<BusinessSummary> {
    const range = dayRange(fromDate, toDate)!;
    const [appointments, payments, deposits] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { startTime: range },
        select: { status: true, finalPrice: true },
      }),
      this.prisma.payment.findMany({
        where: { status: 'verified', receivedAt: range },
        select: { kind: true, amount: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          kind: 'deposit',
          status: 'verified',
          appointment: { startTime: range },
        },
        _sum: { amount: true },
      }),
    ]);
    return summarizeBusiness({
      appointments,
      payments,
      depositsIls: deposits._sum.amount ?? 0,
    });
  }
}
