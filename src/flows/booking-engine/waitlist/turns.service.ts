import { Injectable } from '@nestjs/common';
import { appointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { bookingRequestDetailsSchema, CONSULTATION_MINUTES } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { offeredAt, windowAround } from '../../../domain/waitlist/waitlist.rules.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { TIMER_FACTS, type EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { onDay, quietHoldUntil } from '../slots/probe.rules.js';
import type { SlotCheck } from '../slots/slot.service.js';
import { SlotService } from '../slots/slot.service.js';

/** A request with a slot it is confirming or waiting on: joining the list for another slot keeps it (R35). */
const KEEPS_SLOT = new Set(['confirming_slot', 'awaiting_staff']);

/** The customer's side of the waitlist in a turn (docs/bot-spec/05): joining, and taking an offered slot. */
@Injectable()
export class WaitlistTurns {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly requests: BookingRequestsService,
    private readonly waitlists: WaitlistService,
    private readonly slots: SlotService,
  ) {}

  /**
   * With a held or confirmed appointment the entry is on the wanted slot only and keeps the appointment
   * (R35), also when they were moving it: a request still looking for a time closes, one with a slot goes on. So it does while the customer is confirming another slot, and the request stays (C2 of the live
   * test), the entry following the appointment it becomes. Without either it waits for a window around the
   * wanted slot, and the open request is closed so a taken offer can open a new one (R36). `artistId`: the artist they
   * named with the wish, else the request's.
   */
  async join(
    tx: Tx,
    steps: EngineStep[],
    input: { customerId: string; start: Date; appointmentId: string | null; openRequestId: string | null; artistId?: string; now: Date; hours?: { from: number; to: number } },
  ): Promise<void> {
    const appointment = input.appointmentId ? await tx.appointment.findUnique({ where: { id: input.appointmentId } }) : null;
    const request = input.openRequestId ? await tx.bookingRequest.findUnique({ where: { id: input.openRequestId } }) : null;
    const keepsRequest = request?.proposedStart && KEEPS_SLOT.has(request.state);
    const preferredStaffId = input.artistId ?? request?.staffId ?? null;
    const entry = appointment
      ? await this.waitlists.join(tx, { customerId: input.customerId, preferredStaffId: appointment.staffId, currentAppointmentId: appointment.id, wantedStart: input.start })
      : keepsRequest
        ? await this.waitlists.join(tx, { customerId: input.customerId, preferredStaffId, wantedStart: input.start })
        : await this.waitlists.join(tx, { customerId: input.customerId, preferredStaffId, wantedStart: input.start, window: windowAround(input.start, input.hours) });
    if (request && !keepsRequest && (!appointment || request.replacesAppointmentId === appointment.id)) await this.engine.bookingRequest(tx, steps, request.id, 'cancelled', TIMER_FACTS, 'customer');
    steps.push({ entity: 'waitlist', id: entry.id, event: 'created', from: 'waiting', to: 'waiting', effects: [] });
  }

  /** The offered slot checked against the calendar before the turn's transaction; the offer's own block does not count. */
  async checkOffer(entryId: string, customerId: string, now: Date): Promise<{ start: Date; check: SlotCheck } | null> {
    const e = await this.prisma.waitlistEntry.findUnique({ where: { id: entryId }, include: { offeredAppointment: true, currentAppointment: true } });
    const start = e && offeredAt(e);
    const staffId = e?.offeredStaffId ?? e?.offeredAppointment?.staffId;
    if (!e || !start || !staffId) return null;
    const minutes = e.currentAppointment?.durationMinutes ?? e.offeredMinutes ?? e.offeredAppointment?.durationMinutes ?? CONSULTATION_MINUTES;
    return { start, check: await this.slots.check({ staffId, start, durationMinutes: minutes, customerId, now }) };
  }

  /**
   * The customer took the offer (W4, W5). With an appointment it moves there now, form and deposit with it;
   * without one a request opens at confirming the slot and goes on as usual, staff approval included.
   * Returns the request it opened.
   */
  async take(tx: Tx, steps: EngineStep[], entryId: string, start: Date, conversationId: string): Promise<string | null> {
    const e = await tx.waitlistEntry.findUniqueOrThrow({ where: { id: entryId }, include: { offeredAppointment: true, currentAppointment: true } });
    const current = e.currentAppointment;
    if (current && ['held', 'confirmed'].includes(appointmentMachineState(current))) {
      const request = await this.requests.startReplacement(tx, current, conversationId, start);
      const facts = { ...TIMER_FACTS, kind: current.kind === 'consultation' ? ('consultation' as const) : ('session' as const), slotCheck: 'ok' as const, staffApproval: false };
      await this.engine.bookingRequest(tx, steps, request.id, 'slot_confirmed', facts, 'customer');
      return request.id;
    }
    const last = await tx.bookingRequest.findFirst({ where: { customerId: e.customerId }, orderBy: { createdAt: 'desc' } });
    const kind = last?.kind ?? 'consultation';
    const staffId = e.offeredStaffId ?? e.offeredAppointment?.staffId ?? last?.staffId ?? null;
    if (kind !== 'consultation' && !last?.estimate) {
      // BC-174: nobody said yet how long this tattoo takes, so the time is kept while the artist estimates it.
      const details = { ...bookingRequestDetailsSchema.parse(last?.details ?? {}), slotText: onDay(start) };
      const kept = staffId ? { start, staffId, until: quietHoldUntil(start, new Date()) } : undefined;
      const waiting = await this.requests.startAwaitingEstimate(tx, { customerId: e.customerId, conversationId, staffId, details, ...(kept ? { kept } : {}) });
      steps.push({ entity: 'booking_requests', id: waiting.id, event: 'created', from: 'awaiting_estimate', to: 'awaiting_estimate', effects: ['open_estimate_card', 'tell_sent_to_artist'] });
      return waiting.id;
    }
    const request = await this.requests.startAtSlot(tx, {
      customerId: e.customerId,
      conversationId,
      kind,
      staffId,
      details: last?.details ?? null,
      estimate: last?.estimate ?? null,
      proposedStart: start,
    });
    steps.push({ entity: 'booking_requests', id: request.id, event: 'created', from: 'confirming_slot', to: 'confirming_slot', effects: ['send_slot_confirmation'] });
    return request.id;
  }
}
