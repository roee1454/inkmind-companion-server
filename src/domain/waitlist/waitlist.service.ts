import { Injectable } from '@nestjs/common';
import type {
  AppointmentSource,
  WaitlistStatus,
} from '../../generated/prisma/enums.js';
import type { MachineActor } from '../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../platform/machines/run-machine.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import {
  waitlistMachine,
  waitlistMachineState,
  waitlistStatusFor,
  type WaitlistMachineEvent,
} from './machine/machine.rules.js';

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

  /** Newest first, optionally one status; each with the customer and the appointment they hold. */
  list(status?: WaitlistStatus) {
    return this.prisma.waitlistEntry.findMany({
      where: { status },
      include: { customer: true, currentAppointment: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  withCustomer(id: string) {
    return this.prisma.waitlistEntry.findUniqueOrThrow({
      where: { id },
      include: { customer: true },
    });
  }

  withCustomerAndOffer(id: string) {
    return this.prisma.waitlistEntry.findUniqueOrThrow({
      where: { id },
      include: { customer: true, offeredAppointment: true },
    });
  }

  /** The customer's open request to be moved up from this appointment, if any. */
  watchingFor(customerId: string, currentAppointmentId: string) {
    return this.prisma.waitlistEntry.findFirst({
      where: { customerId, currentAppointmentId, status: 'watching' },
    });
  }

  /** Entries still watching with no offer in flight that would take a slot of this artist, oldest first. */
  watchingForArtist(staffId: string) {
    return this.prisma.waitlistEntry.findMany({
      where: {
        status: 'watching',
        offeredAppointmentId: null,
        OR: [{ preferredStaffId: null }, { preferredStaffId: staffId }],
      },
      include: { currentAppointment: true, customer: true },
      orderBy: { createdAt: 'asc' },
    });
  }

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

  /**
   * Runs one machine event (docs/bot-spec/05-waitlist.md). `slot` is the freed slot of `slot_freed`: it is
   * remembered, so the same slot is never offered to this entry twice.
   */
  async move(
    tx: Tx,
    id: string,
    event: WaitlistMachineEvent,
    actor: MachineActor,
    slot?: Date,
    offeredAppointmentId?: string,
  ) {
    const row = await tx.waitlistEntry.findUniqueOrThrow({ where: { id } });
    const from = waitlistMachineState(row.status);
    const offeredBefore = slot !== undefined && row.offeredSlots.some((s) => s.getTime() === slot.getTime());
    return runMachine(tx, {
      def: waitlistMachine,
      entity: 'waitlist',
      row: { id, state: from, version: row.version },
      event,
      facts: { slotOfferedBefore: offeredBefore, lapsedOffers: row.lapsedOffers },
      actor,
      write: async (to, version) =>
        (
          await tx.waitlistEntry.updateMany({
            where: { id, version },
            data: {
              status: waitlistStatusFor(to, event),
              version: nextVersion(from, to),
              ...(event === 'slot_freed' && slot ? { offeredSlots: { push: slot }, offeredAppointmentId } : {}),
              ...(event === 'offer_timer_due' ? { lapsedOffers: { increment: 1 } } : {}),
            },
          })
        ).count === 1,
    });
  }
}
