import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable } from '@nestjs/common';
import type { Appointment, Staff } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** A booking that started less than this long ago still counts as "the customer's current appointment". */
export const ACTIVE_APPOINTMENT_GRACE_MS = 3 * 60 * 60 * 1000;

export type ActiveAppointment = Appointment & {
  staff: Staff | null;
  /** A verified deposit is in the ledger (the old `deposit_paid` flag, derived). */
  depositPaid: boolean;
};

/** Which appointment the bot is talking about with a customer. Ported from `getActiveAppointmentForBot`. */
@Injectable()
export class ActiveAppointmentService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The customer's earliest pending or confirmed appointment that has not ended long ago, or the one
   * named by `appointmentId` when it is theirs and still active. `null` when there is none.
   */
  async forBot(
    customerId: string,
    appointmentId?: string,
    now: Date = new Date(),
  ): Promise<ActiveAppointment | null> {
    const threshold = new Date(now.getTime() - ACTIVE_APPOINTMENT_GRACE_MS);
    const specific = appointmentId?.trim();
    const found = await this.prisma.appointment.findFirst({
      where: {
        customerId,
        status: { in: ACTIVE_APPOINTMENT_STATUSES },
        startTime: { gte: threshold },
        ...(specific ? { id: specific } : {}),
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
    return found ? (await this.withDeposit([found]))[0] : null;
  }

  /** All of the customer's pending or confirmed appointments that have not ended long ago, earliest first. */
  async allForBot(
    customerId: string,
    now: Date = new Date(),
  ): Promise<ActiveAppointment[]> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        customerId,
        status: { in: ACTIVE_APPOINTMENT_STATUSES },
        startTime: {
          gte: new Date(now.getTime() - ACTIVE_APPOINTMENT_GRACE_MS),
        },
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
    return this.withDeposit(rows);
  }

  /** Marks which appointments have a verified deposit in the payments ledger. */
  async withDeposit<T extends { id: string }>(
    rows: T[],
  ): Promise<(T & { depositPaid: boolean })[]> {
    if (rows.length === 0) return [];
    const paid = await this.prisma.payment.findMany({
      where: {
        appointmentId: { in: rows.map((r) => r.id) },
        kind: 'deposit',
        status: 'verified',
      },
      select: { appointmentId: true },
    });
    const ids = new Set(paid.map((p) => p.appointmentId));
    return rows.map((r) => ({ ...r, depositPaid: ids.has(r.id) }));
  }
}
