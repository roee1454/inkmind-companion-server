import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { dayRange } from '../agent/tool.rules.js';

/** What the calendar tools read: appointments, the people on them, and the artists' hours. */
@Injectable()
export class AssistantCalendarReads {
  constructor(private readonly prisma: PrismaService) {}

  appointmentsBetween(from: Date, to: Date, staffId?: string) {
    return this.prisma.appointment.findMany({
      where: { startTime: { gte: from, lte: to }, staffId },
      include: {
        customer: true,
        staff: true,
        project: true,
        payments: {
          where: { kind: 'deposit', status: 'verified' },
          select: { id: true },
        },
      },
      orderBy: { startTime: 'asc' },
    });
  }

  /** Pending or confirmed appointments with no verified deposit in the ledger. */
  withoutVerifiedDeposit(fromDate?: string, toDate?: string) {
    return this.prisma.appointment.findMany({
      where: {
        status: { in: ['pending', 'confirmed'] },
        startTime: dayRange(fromDate, toDate),
        payments: { none: { kind: 'deposit', status: 'verified' } },
      },
      include: { customer: true, project: true },
      orderBy: { startTime: 'asc' },
    });
  }

  appointment(id: string) {
    return this.prisma.appointment.findUniqueOrThrow({ where: { id } });
  }

  appointmentWithCustomer(id: string) {
    return this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      include: { customer: true },
    });
  }

  appointmentWithCustomerAndProject(id: string) {
    return this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      include: { customer: true, project: true },
    });
  }

  staff(id: string) {
    return this.prisma.staff.findUniqueOrThrow({ where: { id } });
  }

  allStaff() {
    return this.prisma.staff.findMany({ orderBy: { name: 'asc' } });
  }

  async workHoursOf(staffId: string) {
    const row = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { workHours: true },
    });
    return row?.workHours;
  }
}
