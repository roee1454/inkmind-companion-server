import { Injectable, type OnModuleInit } from '@nestjs/common';
import { bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { overlaps } from '../slots/slot.rules.js';
import { SlotService } from '../slots/slot.service.js';
import { requestFacts } from '../turn/request.rules.js';

/**
 * R47: staff may book anyone on a slot a customer is waiting on for approval. The waiting request goes back
 * to choosing a slot, and the customer hears an apology with the nearest free slots (and the waitlist).
 */
@Injectable()
export class SlotTakenListener implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly slots: SlotService,
    private readonly teller: CustomerTeller,
  ) {}

  onModuleInit(): void {
    this.bus.on('appointment.changed', ({ appointmentId }) => this.onChanged(appointmentId));
  }

  async onChanged(appointmentId: string): Promise<void> {
    const settings = await this.settings.get();
    if (settings.botEngine !== 'machines') return;
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt?.staffId || (appt.status !== 'pending' && appt.status !== 'confirmed')) return;
    const dayStart = new Date(appt.startTime);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const waiting = await this.prisma.bookingRequest.findMany({
      where: { state: 'awaiting_staff', softHold: true, staffId: appt.staffId, customerId: { not: appt.customerId }, proposedStart: { gte: dayStart, lt: dayEnd } },
    });
    const activeArtists = await this.prisma.staff.count({ where: { active: true } });
    for (const r of waiting) {
      const minutes = r.estimate === null ? 120 : bookingEstimateSchema.parse(r.estimate).durationMinutes;
      if (!r.proposedStart || !overlaps(r.proposedStart, minutes, appt.startTime, appt.durationMinutes ?? 120)) continue;
      const wanted = r.proposedStart;
      const facts = requestFacts({
        kind: r.kind === 'consultation' || r.kind === 'session' ? r.kind : null,
        details: bookingRequestDetailsSchema.parse(r.details ?? {}),
        bigPiece: false,
        activeArtists,
        slotCheck: 'taken',
        staffApproval: settings.staffApprovalBeforeHold,
      });
      const { steps } = await this.engine.run((tx, steps) => this.engine.bookingRequest(tx, steps, r.id, 'slot_taken_by_staff', facts, 'system', { proposedStart: null }));
      if (!steps.length) continue;
      const check = await this.slots.check({ staffId: appt.staffId, start: wanted, durationMinutes: minutes, requestId: r.id, customerId: r.customerId });
      await this.teller.tell(steps, 'staff', r.customerId, { lost: { check, wanted } });
    }
  }
}
