import { Injectable } from '@nestjs/common';
import type { BookingRequest, Prisma } from '../../generated/prisma/client.js';
import type { AppointmentKind, BookingRequestState } from '../../generated/prisma/enums.js';
import type { MachineActor } from '../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { type BookingEstimate, bookingEstimateSchema, type BookingRequestDetails, bookingRequestDetailsSchema } from './booking-requests.rules.js';
import {
  bookingRequestMachine,
  type BookingRequestMachineEvent,
  type BookingRequestMachineFacts,
} from './machine/machine.rules.js';

const OPEN = { notIn: [...bookingRequestMachine.final] };
/** Open states in which the request waits for staff, not for the customer. */
const WAITS_FOR_STAFF = new Set<string>(['awaiting_estimate', 'awaiting_staff']);

/** The only writer of `booking_requests`. The machine runner moves `state`; this service owns the row. */
@Injectable()
export class BookingRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The open request the customer is talking about now. A customer has one open request for themselves and one for
   * each person they book for (B-28, partial unique index): the oldest that waits for the customer comes first, so
   * the requests are taken one after the other; else the oldest that waits for staff.
   */
  async openFor(customerId: string, db: Tx | PrismaService = this.prisma) {
    const open = await db.bookingRequest.findMany({ where: { customerId, state: OPEN }, orderBy: { createdAt: 'asc' } });
    return open.find((r) => !WAITS_FOR_STAFF.has(r.state)) ?? open[0] ?? null;
  }

  /** The other open requests of the customer, oldest first: the people still to be booked after this one (B-28). */
  othersOpen(customerId: string, exceptId: string, db: Tx | PrismaService = this.prisma) {
    return db.bookingRequest.findMany({ where: { customerId, state: OPEN, id: { not: exceptId } }, orderBy: { createdAt: 'asc' } });
  }

  /** `details` are what the customer said before the request opened (size, description); they are not asked again. */
  start(
    input: { customerId: string; participant?: string; state?: BookingRequestState; conversationId?: string; kind?: AppointmentKind; details?: BookingRequestDetails; staffId?: string; anyArtist?: boolean },
    db: Tx | PrismaService = this.prisma,
  ) {
    const { details, ...rest } = input;
    return db.bookingRequest.create({ data: { ...rest, ...(details ? { details: bookingRequestDetailsSchema.parse(details) } : {}) } });
  }

  /**
   * A request to move an appointment to another time (A8, A15): what the customer and the artist settled
   * is kept, so it starts at choosing the slot.
   */
  async startReplacement(
    tx: Tx,
    appointment: { id: string; customerId: string; staffId: string | null; kind: AppointmentKind; projectId: string | null },
    conversationId: string | null,
    /** A slot already settled (a waitlist offer taken, W4): the request starts at confirming it. */
    at?: Date,
  ) {
    const original = await tx.bookingRequest.findUnique({ where: { appointmentId: appointment.id } });
    return tx.bookingRequest.create({
      data: {
        customerId: appointment.customerId,
        conversationId: conversationId ?? original?.conversationId ?? null,
        state: at ? 'confirming_slot' : 'choosing_slot',
        proposedStart: at ?? null,
        kind: appointment.kind,
        staffId: appointment.staffId,
        details: original?.details ?? undefined,
        estimate: original?.estimate ?? undefined,
        replacesAppointmentId: appointment.id,
        projectId: appointment.projectId,
      },
    });
  }

  /**
   * A20: the studio cancelled; a new time is offered with what the customer and the artist had settled. It
   * replaces nothing: the cancelled appointment's deposit stays with staff.
   */
  async startAfterStudioCancel(tx: Tx, appointment: { id: string; customerId: string; staffId: string | null; kind: AppointmentKind; projectId: string }, conversationId: string) {
    const original = await tx.bookingRequest.findUnique({ where: { appointmentId: appointment.id } });
    return tx.bookingRequest.create({
      data: {
        customerId: appointment.customerId,
        conversationId,
        state: 'choosing_slot',
        kind: appointment.kind,
        staffId: appointment.staffId,
        details: original?.details ?? undefined,
        estimate: original?.estimate ?? undefined,
        projectId: appointment.projectId,
      },
    });
  }

  /** A waitlist offer taken with no appointment (W5): a request at confirming the offered slot, like the customer's last one. */
  startAtSlot(
    tx: Tx,
    input: {
      customerId: string;
      conversationId: string;
      kind: AppointmentKind;
      staffId: string | null;
      details: unknown;
      estimate: unknown;
      proposedStart: Date;
    },
  ) {
    const { details, estimate, ...rest } = input;
    return tx.bookingRequest.create({
      data: {
        ...rest,
        state: 'confirming_slot',
        ...(details ? { details: bookingRequestDetailsSchema.parse(details) } : {}),
        ...(estimate ? { estimate: bookingEstimateSchema.parse(estimate) } : {}),
      },
    });
  }

  /** R4: the next session of an open project, with its artist and what the last session took; it starts at choosing the slot. */
  startNextSession(
    tx: Tx,
    input: { customerId: string; conversationId: string; projectId: string; staffId: string; estimate: BookingEstimate | null },
  ) {
    const { estimate, ...rest } = input;
    return tx.bookingRequest.create({
      data: { ...rest, state: 'choosing_slot', kind: 'session', ...(estimate ? { estimate: bookingEstimateSchema.parse(estimate) } : {}) },
    });
  }

  /** R50: a new request with an abandoned one's choices (kind, artist, details, estimate, project); the slot is chosen again. */
  resume(tx: Tx, from: BookingRequest, input: { customerId: string; conversationId: string }) {
    return tx.bookingRequest.create({
      data: {
        ...input,
        state: 'choosing_slot',
        kind: from.kind,
        staffId: from.staffId,
        anyArtist: from.anyArtist,
        projectId: from.projectId,
        ...(from.details === null ? {} : { details: bookingRequestDetailsSchema.parse(from.details) }),
        ...(from.estimate === null ? {} : { estimate: bookingEstimateSchema.parse(from.estimate) }),
      },
    });
  }

  /** Slots staff are deciding on (awaiting_staff with a soft hold): not offered to other customers. */
  softHolds(staffId: string, from: Date, to: Date, exceptId?: string) {
    return this.prisma.bookingRequest.findMany({
      where: { staffId, softHold: true, state: 'awaiting_staff', proposedStart: { gte: from, lt: to }, id: { not: exceptId } },
      select: { id: true, proposedStart: true, estimate: true },
    });
  }

  attachAppointment(tx: Tx, id: string, appointmentId: string) {
    return tx.bookingRequest.update({ where: { id }, data: { appointmentId } });
  }

  /** Runs one machine event; `data` is written with the new state (details, slot, estimate...). */
  /** Inspiration images the customer sent: kept on the request, nothing moves (R17). */
  async addReferences(tx: Tx, id: string, keys: string[]): Promise<void> {
    const row = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { details: true } });
    const details = bookingRequestDetailsSchema.parse(row.details ?? {});
    await tx.bookingRequest.update({ where: { id }, data: { details: { ...details, references: [...details.references, ...keys] } } });
  }

  async move(
    tx: Tx,
    id: string,
    event: BookingRequestMachineEvent,
    facts: BookingRequestMachineFacts,
    actor: MachineActor,
    data: Omit<Prisma.BookingRequestUncheckedUpdateInput, 'state' | 'version'> = {},
    actorId?: string,
  ) {
    const row = await tx.bookingRequest.findUniqueOrThrow({ where: { id } });
    return runMachine(tx, {
      def: bookingRequestMachine,
      entity: 'booking_requests',
      row,
      event,
      facts,
      actor,
      actorId,
      write: async (to, version, effects) =>
        (
          await tx.bookingRequest.updateMany({
            where: { id, version },
            // The soft hold lives exactly as long as awaiting_staff: the machine sets it on entry and releases it on every exit.
            data: {
              ...data,
              ...(effects.includes('switch_to_consultation') ? { kind: 'consultation' } : {}),
              state: to,
              softHold: to === 'awaiting_staff',
              version: nextVersion(row.state, to),
            },
          })
        ).count === 1,
    });
  }
}
