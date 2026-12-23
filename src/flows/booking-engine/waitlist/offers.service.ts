import { Injectable } from '@nestjs/common';
import type { WaitlistMachineEvent } from '../../../domain/waitlist/machine/machine.rules.js';
import { offerStart } from '../../../domain/waitlist/waitlist.rules.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { type EngineStep, isWaitlistNotice } from '../booking-engine.rules.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { TimerScheduler } from '../timers/scheduler.service.js';

/** A slot with no length on record is offered as two hours, as the engine books one. */
const DEFAULT_MINUTES = 120;

/**
 * docs/bot-spec/05-waitlist.md: a freed slot goes to the first entry in line it fits (FIFO), held for them
 * for the offer time; a refused or lapsed offer passes it to the next one, and when no one takes it the
 * slot is simply free again.
 */
@Injectable()
export class WaitlistOffers {
  constructor(
    private readonly waitlists: WaitlistService,
    private readonly teller: CustomerTeller,
    private readonly timers: TimerScheduler,
  ) {}

  /** A request with a waitlist entry beside it became an appointment: the entry now follows it (R35). */
  attachHeld(tx: Tx, customerId: string, appointmentId: string, replaces: string | null): Promise<void> {
    return this.waitlists.attachCurrent(tx, customerId, appointmentId, replaces);
  }

  async move(tx: Tx, steps: EngineStep[], id: string, event: WaitlistMachineEvent, actor: MachineActor, slot?: Date, freedId?: string, actorId?: string) {
    const before = await tx.waitlistEntry.findUniqueOrThrow({ where: { id }, select: { offeredAppointmentId: true, offeredStaffId: true, offeredMinutes: true, offeredSlots: true } });
    const r = await this.waitlists.move(tx, id, event, actor, slot, freedId, actorId);
    if (r.ok) steps.push({ entity: 'waitlist', id, event, from: r.from, to: r.to, effects: r.effects });
    // The slot passes on as this entry was offered it: the appointment's row may describe a time it still holds.
    const last = before.offeredSlots.at(-1);
    const kept = before.offeredStaffId && last ? { staffId: before.offeredStaffId, start: last, durationMinutes: before.offeredMinutes ?? DEFAULT_MINUTES } : undefined;
    if (r.ok && r.effects.includes('offer_next') && before.offeredAppointmentId) await this.slotFreed(tx, steps, before.offeredAppointmentId, new Date(), kept);
    return r;
  }

  /** The appointment's slot came free (cancelled, hold expired, moved): offered to the first entry it fits. */
  async slotFreed(tx: Tx, steps: EngineStep[], appointmentId: string, now = new Date(), freed?: { staffId: string | null; start: Date; durationMinutes: number }): Promise<void> {
    const a = await tx.appointment.findUnique({ where: { id: appointmentId } });
    // Staff may have moved the row since (BC-160): the slot it freed comes with the event.
    const staffId = freed ? freed.staffId : a?.staffId;
    if (!a || !staffId) return;
    const slot = { staffId, start: freed?.start ?? a.startTime, durationMinutes: freed?.durationMinutes ?? a.durationMinutes ?? DEFAULT_MINUTES, customerId: a.customerId };
    for (const e of await this.waitlists.waiting(tx)) {
      const at = offerStart({ ...e, current: e.currentAppointment }, slot, now);
      if (!at) continue;
      const r = await this.move(tx, steps, e.id, 'slot_freed', 'system', slot.start, appointmentId);
      if (!r.ok) continue;
      await this.waitlists.rememberOffered(tx, e.id, slot);
      return;
    }
  }

  /** After commit: each offer, removal or expiry is told to that entry's own customer, never to whoever freed the slot. */
  async tellAfterCommit(steps: readonly EngineStep[]): Promise<void> {
    for (const step of steps.filter(isWaitlistNotice)) {
      const reached = await this.teller.tellWaitlist(step);
      // B-34: an offer the customer never got (no template outside the 24 hours, bot off) does not hold the slot
      // for them: it lapses now and passes to the next in line.
      if (!reached && step.effects.includes('send_offer'))
        await this.timers.set({ entity: 'waitlist', id: step.id, event: 'offer_timer_due', state: 'offered', at: new Date() });
    }
  }
}
