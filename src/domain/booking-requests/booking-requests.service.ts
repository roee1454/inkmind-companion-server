import { Injectable } from '@nestjs/common';
import { type Appointment, type BookingRequest, Prisma } from '../../generated/prisma/client.js';
import type { AppointmentKind, BookingRequestState } from '../../generated/prisma/enums.js';
import type { MachineActor } from '../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { type BookingEstimate, bookingEstimateSchema, type BookingRequestDetails, bookingRequestDetailsSchema, termsOf } from './booking-requests.rules.js';
import {
  bookingRequestMachine,
  type BookingRequestMachineEvent,
  type BookingRequestMachineFacts,
} from './machine/machine.rules.js';

const OPEN = { notIn: [...bookingRequestMachine.final] };
/** Open states in which the request waits for staff, not for the customer. */
const WAITS_FOR_STAFF = new Set<string>(['awaiting_estimate', 'awaiting_staff']);
/** States in which a quiet hold keeps its time: before a slot is proposed (BC-085). */
export const QUIET_HOLD_STATES = ['choosing_kind', 'choosing_artist', 'collecting_details', 'awaiting_estimate', 'choosing_slot'] as const;

/** An appointment a request books again, at another time: its people, its project and its own terms. */
type BookedAgain = Pick<Appointment, 'id' | 'customerId' | 'participant' | 'staffId' | 'kind' | 'projectId' | 'priceMin' | 'priceMax' | 'durationMinutes'>;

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
    appointment: BookedAgain,
    conversationId: string | null,
    /** A slot already settled (a waitlist offer taken, W4): the request starts at confirming it. */
    at?: Date,
  ) {
    const original = await tx.bookingRequest.findUnique({ where: { appointmentId: appointment.id } });
    const estimate = await this.termsNow(tx, appointment, original);
    return tx.bookingRequest.create({
      data: {
        customerId: appointment.customerId,
        participant: appointment.participant,
        conversationId: conversationId ?? original?.conversationId ?? null,
        state: at ? 'confirming_slot' : 'choosing_slot',
        proposedStart: at ?? null,
        kind: appointment.kind,
        staffId: appointment.staffId,
        details: original?.details ?? undefined,
        estimate,
        replacesAppointmentId: appointment.id,
        projectId: appointment.projectId,
      },
    });
  }

  /**
   * The studio cancelled (A20) or the customer did not come (BC-188); a new time is offered with what the customer and
   * the artist had settled. It replaces nothing: that appointment's deposit stays with staff. One person has one open request, so a move
   * of this very appointment goes on as a new booking, and with a request open for something else none is started (null).
   */
  async startAgain(
    tx: Tx,
    appointment: BookedAgain,
    conversationId: string,
  ): Promise<BookingRequest | null> {
    const open = await tx.bookingRequest.findFirst({ where: { customerId: appointment.customerId, participant: appointment.participant, state: OPEN } });
    if (open) return open.replacesAppointmentId === appointment.id ? tx.bookingRequest.update({ where: { id: open.id }, data: { replacesAppointmentId: null } }) : null;
    const original = await tx.bookingRequest.findUnique({ where: { appointmentId: appointment.id } });
    return tx.bookingRequest.create({
      data: {
        customerId: appointment.customerId,
        participant: appointment.participant,
        conversationId,
        state: 'choosing_slot',
        kind: appointment.kind,
        staffId: appointment.staffId,
        details: original?.details ?? undefined,
        estimate: await this.termsNow(tx, appointment, original),
        projectId: appointment.projectId,
      },
    });
  }

  /** The appointment's length, price and deposit as they are now: staff may have changed them since the estimate. */
  private async termsNow(tx: Tx, appointment: BookedAgain, original: Pick<BookingRequest, 'estimate'> | null): Promise<BookingEstimate> {
    const deposit = await tx.deposit.findUnique({ where: { appointmentId: appointment.id }, select: { amount: true } });
    const sessions = original?.estimate ? bookingEstimateSchema.parse(original.estimate).sessions : 1;
    return termsOf({ ...appointment, deposit }, sessions);
  }

  /** Staff changed an appointment the customer is moving: the new time is looked for by its terms as they are now. */
  async followTerms(tx: Tx, appointment: BookedAgain): Promise<void> {
    for (const open of await tx.bookingRequest.findMany({ where: { replacesAppointmentId: appointment.id, state: OPEN } }))
      await tx.bookingRequest.update({ where: { id: open.id }, data: { estimate: await this.termsNow(tx, appointment, open) } });
  }

  /**
   * A tattoo that would go straight to a slot, with no length and deposit of its own known (BC-174): the artist is asked
   * for them first. `kept` is a time the customer already said yes to, kept quietly for them meanwhile (BC-085).
   */
  startAwaitingEstimate(
    tx: Tx,
    input: { customerId: string; conversationId: string; staffId: string | null; projectId?: string; details: BookingRequestDetails; kept?: { start: Date; staffId: string; until: Date } },
  ) {
    const { kept, details, ...rest } = input;
    return tx.bookingRequest.create({
      data: {
        ...rest,
        state: 'awaiting_estimate',
        kind: 'session',
        details: bookingRequestDetailsSchema.parse(details),
        ...(kept ? { quietHoldStart: kept.start, quietHoldStaffId: kept.staffId, quietHoldUntil: kept.until } : {}),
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

  /**
   * R4: the next session of an open project, with its artist and what the last session took; it starts at choosing the
   * slot. BC-193: also the first one after a consultation, with what was said about the tattoo before.
   */
  startNextSession(
    tx: Tx,
    input: { customerId: string; participant?: string | null; conversationId: string; projectId: string; staffId: string; details?: BookingRequestDetails; estimate: BookingEstimate },
  ) {
    const { estimate, details, ...rest } = input;
    return tx.bookingRequest.create({
      data: { ...rest, state: 'choosing_slot', kind: 'session', estimate: bookingEstimateSchema.parse(estimate), ...(details ? { details: bookingRequestDetailsSchema.parse(details) } : {}) },
    });
  }

  /** BC-193: the artist changed the estimate while the customer still chooses a time. */
  reprice(tx: Tx, id: string, estimate: BookingEstimate) {
    return tx.bookingRequest.update({ where: { id }, data: { estimate: bookingEstimateSchema.parse(estimate) } });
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

  /**
   * Slots others are deciding on, not offered to other customers: staff on a proposed slot (awaiting_staff with a
   * soft hold), and a time the bot told a customer is free before the slot stage (BC-085), until it lapses.
   */
  async softHolds(staffId: string, from: Date, to: Date, exceptId?: string, now = new Date()) {
    const [staff, quiet] = await Promise.all([
      this.prisma.bookingRequest.findMany({
        where: { staffId, softHold: true, state: 'awaiting_staff', proposedStart: { gte: from, lt: to }, id: { not: exceptId } },
        select: { id: true, proposedStart: true, estimate: true },
      }),
      this.prisma.bookingRequest.findMany({
        where: { quietHoldStaffId: staffId, quietHoldStart: { gte: from, lt: to }, quietHoldUntil: { gt: now }, state: { in: [...QUIET_HOLD_STATES] }, id: { not: exceptId } },
        select: { id: true, quietHoldStart: true, estimate: true },
      }),
    ]);
    return [...staff, ...quiet.map((q) => ({ id: q.id, proposedStart: q.quietHoldStart, estimate: q.estimate }))];
  }

  /**
   * BC-085: what the customer asked about the calendar before the slot stage, kept on the request: the slot, and a time found free, kept quietly until `hold.until`; `hold: null` lets it go.
   */
  async rememberSlot(id: string, said: { slotText: string } | null, hold: { start: Date; staffId: string; until: Date } | null) {
    const row = await this.prisma.bookingRequest.findUniqueOrThrow({ where: { id }, select: { details: true } });
    const details = bookingRequestDetailsSchema.parse(row.details ?? {});
    await this.prisma.bookingRequest.update({
      where: { id },
      data: {
        ...(said ? { details: { ...details, ...said } } : {}),
        quietHoldStart: hold?.start ?? null,
        quietHoldStaffId: hold?.staffId ?? null,
        quietHoldUntil: hold?.until ?? null,
      },
    });
  }

  /** The details as they stand after a change to the tattoo, merged by the caller. */
  async keepDetails(tx: Tx, id: string, details: BookingRequestDetails): Promise<void> {
    await tx.bookingRequest.update({ where: { id }, data: { details: bookingRequestDetailsSchema.parse(details) } });
  }

  /** The customer never got the question about the missing details: it counts as not asked. */
  async followUpUnsaid(tx: Tx, id: string): Promise<void> {
    const { details } = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { details: true } });
    await this.keepDetails(tx, id, { ...bookingRequestDetailsSchema.parse(details ?? {}), followUpAsked: false });
  }

  /** The new time said with "move my appointment", on the request that moves it: checked once it asks for a slot. */
  async keepSlotWords(tx: Tx, id: string, slotText: string): Promise<void> {
    const { details } = await tx.bookingRequest.findUniqueOrThrow({ where: { id }, select: { details: true } });
    await tx.bookingRequest.update({ where: { id }, data: { details: { ...bookingRequestDetailsSchema.parse(details ?? {}), slotText } } });
  }

  /**
   * An appointment or a project went from one artist to another: the open requests about it that were with the
   * previous artist (one that moves the appointment, a next session of the project) go on with the new one, and a
   * time kept quietly in the previous artist's calendar is let go.
   */
  followArtist(about: { appointmentId: string } | { projectId: string }, from: string | null, to: string) {
    const which = 'appointmentId' in about ? { replacesAppointmentId: about.appointmentId } : { projectId: about.projectId };
    return this.prisma.bookingRequest.updateMany({
      where: { state: OPEN, staffId: from, ...which },
      data: { staffId: to, quietHoldStart: null, quietHoldStaffId: null, quietHoldUntil: null },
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
              // The tattoo's terms are not the consultation's.
              ...(effects.includes('switch_to_consultation') ? { kind: 'consultation', estimate: Prisma.DbNull } : {}),
              state: to,
              softHold: to === 'awaiting_staff',
              // BC-085: a quiet hold ends when a slot is proposed or the request closes.
              ...((QUIET_HOLD_STATES as readonly string[]).includes(to) ? {} : { quietHoldStart: null, quietHoldStaffId: null, quietHoldUntil: null }),
              version: nextVersion(row.state, to),
            },
          })
        ).count === 1,
    });
  }
}
