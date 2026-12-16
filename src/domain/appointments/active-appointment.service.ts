import { Injectable } from '@nestjs/common';
import type { Appointment, Staff } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

/** A booking that started less than this long ago still counts as "the customer's current appointment". */
export const ACTIVE_APPOINTMENT_GRACE_MS = 3 * 60 * 60 * 1000;

export type ActiveAppointment = Appointment & {
  staff: Staff | null;
  /** A verified deposit is in the ledger (the old `deposit_paid` flag, derived). */
  depositPaid: boolean;
};

/** Which appointments a customer has right now: read them and name the one in question. */
@Injectable()
export class ActiveAppointmentService {
  constructor(private readonly prisma: PrismaService) {}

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

  /**
   * The appointment named by `appointmentId` when it is the customer's and still active; without an id, the
   * one their conversation is about (`currentAppointmentId`) while it is active, else their earliest pending or
   * confirmed appointment that has not ended long ago. `null` when there is none.
   */
  async forBot(
    customerId: string,
    appointmentId?: string,
    now: Date = new Date(),
  ): Promise<ActiveAppointment | null> {
    const specific = appointmentId?.trim();
    if (specific) return this.activeById(customerId, specific, now);
    const current = await this.current(customerId, now);
    if (current.appointment) return current.appointment;
    return (await this.activeAppointments(customerId, now))[0] ?? null;
  }

  /**
   * What a staff action without an appointment id acts on: the appointment the conversation is about while it
   * is active. The earliest active one only when nothing was recorded or a single one is left; when the recorded
   * one is gone and several remain, `null`, so staff pick it in the calendar instead of acting on a guess.
   */
  async forStaff(
    customerId: string,
    now: Date = new Date(),
  ): Promise<ActiveAppointment | null> {
    const current = await this.current(customerId, now);
    if (current.appointment) return current.appointment;
    const active = await this.activeAppointments(customerId, now);
    if (!current.recorded || active.length === 1) return active[0] ?? null;
    return null;
  }

  private async current(
    customerId: string,
    now: Date,
  ): Promise<{ recorded: boolean; appointment: ActiveAppointment | null }> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId },
      select: { currentAppointmentId: true },
    });
    const id = conversation?.currentAppointmentId;
    if (!id) return { recorded: false, appointment: null };
    return {
      recorded: true,
      appointment: await this.activeById(customerId, id, now),
    };
  }

  private async activeById(
    customerId: string,
    id: string,
    now: Date,
  ): Promise<ActiveAppointment | null> {
    const threshold = new Date(now.getTime() - ACTIVE_APPOINTMENT_GRACE_MS);
    const found = await this.prisma.appointment.findFirst({
      where: {
        id,
        customerId,
        status: { in: ['pending', 'confirmed'] },
        startTime: { gte: threshold },
      },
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
