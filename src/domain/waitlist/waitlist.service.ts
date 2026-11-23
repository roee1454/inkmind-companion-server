import { Injectable } from '@nestjs/common';
import type { AppointmentSource } from '../../generated/prisma/enums.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';

export interface NewWaitlistEntry {
  customerId: string;
  source: AppointmentSource;
  currentAppointmentId?: string;
  preferredStaffId?: string | null;
  notBefore?: Date | null;
  notes?: string;
}

/** The only writer of `waitlist_entries`: customers waiting for an earlier or another slot. */
@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  async add(entry: NewWaitlistEntry): Promise<void> {
    await this.prisma.waitlistEntry.create({
      data: { ...entry, status: 'watching' },
    });
  }

  async cancel(id: string): Promise<void> {
    await this.prisma.waitlistEntry.update({
      where: { id },
      data: { status: 'cancelled', offeredAppointmentId: null },
    });
  }

  /** The matcher found a candidate for a freed slot; the question to the customer is not sent yet. */
  async attachOffer(tx: Tx, id: string, appointmentId: string): Promise<void> {
    await tx.waitlistEntry.update({
      where: { id },
      data: { offeredAppointmentId: appointmentId },
    });
  }

  /** The question about the offered slot was sent. */
  async markOffered(id: string): Promise<void> {
    await this.prisma.waitlistEntry.update({
      where: { id },
      data: { status: 'offered' },
    });
  }

  async accept(id: string): Promise<void> {
    await this.prisma.waitlistEntry.update({
      where: { id },
      data: { status: 'customer_accepted' },
    });
  }

  async decline(id: string): Promise<void> {
    await this.prisma.waitlistEntry.update({
      where: { id },
      data: { status: 'customer_declined', offeredAppointmentId: null },
    });
  }

  /** The customer's own "move me earlier" request is moot once that booking is cancelled. */
  async cancelWatchingFor(appointmentId: string): Promise<void> {
    await this.prisma.waitlistEntry.updateMany({
      where: { currentAppointmentId: appointmentId, status: 'watching' },
      data: { status: 'cancelled' },
    });
  }

  /**
   * What must happen to the entries that point at an appointment before it goes away. Runs inside
   * the delete's transaction, also for appointments removed because their customer is deleted.
   * Entries hold two optional pointers at appointments, which the database would silently unset and
   * leave the entry in a status that no longer makes sense:
   * - currentAppointment: the customer's own booking they wanted to move earlier. With the booking
   *   gone there is nothing to move, so the entry is cancelled.
   * - offeredAppointment: a freed slot offered to someone else. The offer is void, so that customer
   *   goes back to waiting for the next slot.
   */
  async releaseFor(tx: Tx, appointmentId: string): Promise<void> {
    await tx.waitlistEntry.updateMany({
      where: {
        currentAppointmentId: appointmentId,
        status: { in: ['watching', 'offered'] },
      },
      data: { status: 'cancelled', offeredAppointmentId: null },
    });
    // Offers of this slot to other customers (a null current pointer counts as "not this one").
    const offeredToOthers = {
      offeredAppointmentId: appointmentId,
      OR: [
        { currentAppointmentId: null },
        { currentAppointmentId: { not: appointmentId } },
      ],
    };
    await tx.waitlistEntry.updateMany({
      where: { ...offeredToOthers, status: 'offered' },
      data: { status: 'watching', offeredAppointmentId: null },
    });
    await tx.waitlistEntry.updateMany({
      where: offeredToOthers,
      data: { offeredAppointmentId: null },
    });
  }
}
