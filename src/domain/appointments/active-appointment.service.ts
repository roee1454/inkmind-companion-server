import { Injectable } from '@nestjs/common';
import { toYmd } from '../../platform/common/time/date-utils.js';
import type { Appointment, Staff } from '../../generated/prisma/client.js';
import type { CancelledBy } from '../../generated/prisma/enums.js';
import {
  attribution,
  type StatusActor,
} from '../../platform/history/attribution.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';
import { AppointmentWriter } from './appointment-writer.service.js';

/** A booking that started less than this long ago still counts as "the customer's current appointment". */
export const ACTIVE_APPOINTMENT_GRACE_MS = 3 * 60 * 60 * 1000;

export type ActiveAppointment = Appointment & {
  staff: Staff | null;
  /** A verified deposit is in the ledger (the old `deposit_paid` flag, derived). */
  depositPaid: boolean;
};

export interface PastCustomerAppointmentsInfo {
  isReturning: boolean;
  totalPastAppointments: number;
  lastAppointmentDate: string | null;
  lastStaffName: string | null;
  lastTattooDescription: string | null;
}

/** Which appointments a customer has right now, for the bot and the staff actions: read them, name the one in question, cancel it. */
@Injectable()
export class ActiveAppointmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: AppointmentWriter,
    private readonly waitlist: WaitlistService,
  ) {}

  /** All of the customer's active upcoming appointments (pending or confirmed). */
  async activeAppointments(customerId: string, now: Date = new Date()) {
    const threshold = new Date(now.getTime() - ACTIVE_APPOINTMENT_GRACE_MS);
    const rows = await this.prisma.appointment.findMany({
      where: {
        customerId,
        status: { in: ['pending', 'confirmed'] },
        startTime: { gte: threshold },
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
    return this.withDeposit(rows);
  }

  async pastCustomerInfo(
    customerId: string,
  ): Promise<PastCustomerAppointmentsInfo> {
    const past = await this.prisma.appointment
      .findMany({
        where: {
          customerId,
          OR: [
            { status: 'completed' },
            { status: 'confirmed', startTime: { lt: new Date() } },
          ],
        },
        orderBy: { startTime: 'desc' },
        take: 10,
        include: { staff: true },
      })
      .catch(() => []);
    const latest = past[0];
    if (!latest) {
      return {
        isReturning: false,
        totalPastAppointments: 0,
        lastAppointmentDate: null,
        lastStaffName: null,
        lastTattooDescription: null,
      };
    }
    return {
      isReturning: true,
      totalPastAppointments: past.length,
      lastAppointmentDate: toYmd(latest.startTime),
      lastStaffName: latest.staff?.name || null,
      lastTattooDescription: latest.tattooDescription || null,
    };
  }

  /** Cancels an appointment on the customer's behalf (or the system's) and releases what waited on it. */
  async cancel(
    appointment: Pick<Appointment, 'id'>,
    by: { actor: StatusActor; reason: string; cancelledBy?: CancelledBy } = {
      actor: 'customer',
      reason: 'customer_request',
    },
  ): Promise<void> {
    const before = await this.prisma.appointment.findUnique({
      where: { id: appointment.id },
    });
    await this.prisma.$transaction(async (tx) => {
      await this.writer.update(
        tx,
        appointment.id,
        { status: 'cancelled' },
        attribution(by.actor, by.reason),
        { cancelledBy: by.cancelledBy },
      );
      await this.waitlist.releaseFor(tx, appointment.id);
    });
    if (before && before.status !== 'cancelled') {
      await this.writer.announceChanged(before.id);
      await this.writer.announceFreed(before);
    }
  }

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
        status: { in: ['pending', 'confirmed'] },
        startTime: { gte: threshold },
        ...(specific ? { id: specific } : {}),
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
    return found ? (await this.withDeposit([found]))[0] : null;
  }

  /** The customer's active booking, else their latest appointment that is not cancelled: what a health declaration is about. */
  async forHealthDeclaration(
    customerId: string,
  ): Promise<(Appointment & { staff: Staff | null }) | null> {
    const active = await this.forBot(customerId).catch(() => null);
    if (active) return active;
    return this.prisma.appointment.findFirst({
      where: { customerId, status: { not: 'cancelled' } },
      orderBy: { startTime: 'desc' },
      include: { staff: true },
    });
  }

  /** A pending or confirmed appointment starting after `from` (any, when omitted). */
  async hasBooked(customerId: string, from?: Date): Promise<boolean> {
    return (
      (await this.prisma.appointment.count({
        where: {
          customerId,
          status: { in: ['pending', 'confirmed'] },
          ...(from ? { startTime: { gt: from } } : {}),
        },
      })) > 0
    );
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
