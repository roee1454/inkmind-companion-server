import { Injectable } from '@nestjs/common';
import { AppointmentWriter } from '../../../../domain/appointments/appointment-writer.service.js';
import { appointmentMachineState } from '../../../../domain/appointments/machine/machine.rules.js';
import { bookingRequestDetailsSchema, describeTattoo } from '../../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../../domain/booking-requests/booking-requests.service.js';
import { attribution } from '../../../../platform/history/attribution.js';
import type { Tx } from '../../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../../booking-engine.rules.js';
import type { RequestData } from '../decision/decision.rules.js';
import { TurnReads } from '../reads.service.js';
import { mergeDetails } from '../request.rules.js';
import { changedParts, changeNotice, descriptionAfter } from './change.rules.js';

/**
 * BC-175 (Roee, 2026-12-25): another size, place or sketch for a tattoo already booked goes on that appointment and to
 * its artist. No request opens and the time stays; staff change the length or the price on the appointment itself.
 */
@Injectable()
export class BookedChange {
  constructor(
    private readonly writer: AppointmentWriter,
    private readonly requests: BookingRequestsService,
    private readonly reads: TurnReads,
  ) {}

  async apply(tx: Tx, steps: EngineStep[], input: { appointmentId: string; details: RequestData['details']; bigPiece?: boolean; said: string | null; mediaIds: string[] }): Promise<void> {
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: input.appointmentId }, include: { customer: { select: { name: true } }, bookingRequest: { select: { id: true, details: true } } } });
    const booked = bookingRequestDetailsSchema.parse(a.bookingRequest?.details ?? {});
    const changed = mergeDetails(booked, { ...input.details, ...(input.bigPiece ? { bigPiece: true } : {}) }, { append: true });
    const change = changedParts(input.details, input.bigPiece) ?? (input.said ? `"${input.said}"` : null);
    const tattooDescription = descriptionAfter(a.tattooDescription, describeTattoo(booked), describeTattoo(changed), change);
    if (tattooDescription !== a.tattooDescription) await this.writer.update(tx, a.id, { tattooDescription }, attribution('bot', 'customer_changed_details'));
    if (a.bookingRequest) {
      const pictures = await this.reads.mediaKeys(tx, input.mediaIds);
      await this.requests.keepDetails(tx, a.bookingRequest.id, { ...changed, references: [...changed.references, ...pictures] });
    }
    const state = appointmentMachineState(a);
    const note = changeNotice({ customer: a.customer.name, participant: a.participant, start: a.startTime, before: a.tattooDescription, change, pictures: input.mediaIds.length });
    steps.push({ entity: 'appointments', id: a.id, event: 'details_changed', from: state, to: state, effects: ['notify_details_changed'], note });
  }
}
