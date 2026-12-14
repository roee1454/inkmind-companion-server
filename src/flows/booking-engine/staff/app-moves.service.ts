import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { AppointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { type AppEvents, EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { TimerScheduler } from '../timers/scheduler.service.js';
import { WaitlistOffers } from '../waitlist/offers.service.js';

/** Where a status staff set in the app leaves the appointment, as the machines see it. */
const ENDED: Partial<Record<string, AppointmentMachineState>> = { cancelled: 'cancelled_by_studio', completed: 'completed', no_show: 'no_show' };

/**
 * Staff cancel, close and mark no-shows in the app, outside the engine. The deposit and the health form
 * still hear it (D9: a verified deposit waits to be settled; D10: applied on completion), a freed slot
 * is offered to the waitlist, and a conversation staff took gets its reminder timer.
 */
@Injectable()
export class StaffAppMovesListener implements OnModuleInit {
  constructor(
    private readonly bus: EventBus,
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly offers: WaitlistOffers,
    private readonly timers: TimerScheduler,
  ) {}

  onModuleInit(): void {
    this.bus.on('appointment.changed', ({ appointmentId }) => this.onChanged(appointmentId));
    this.bus.on('appointment.slot-freed', (freed) => this.onFreed(freed));
    this.bus.on('conversation.control-moved', (moved) => this.onControl(moved));
  }

  /** C3: a conversation staff took in the app gets the engine's timers, as if the engine had moved it. */
  async onControl(moved: AppEvents['conversation.control-moved']): Promise<void> {
    if ((await this.settings.get()).botEngine !== 'machines') return;
    await this.timers.afterCommit([{ entity: 'conversations', id: moved.conversationId, event: moved.event, from: moved.from, to: moved.to, effects: [] }]);
  }

  async onChanged(appointmentId: string): Promise<void> {
    if ((await this.settings.get()).botEngine !== 'machines') return;
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, select: { status: true } });
    const to = a && ENDED[a.status];
    if (to) await this.engine.run((tx, steps) => this.engine.reactTo(tx, steps, appointmentId, to));
  }

  async onFreed(freed: AppEvents['appointment.slot-freed']): Promise<void> {
    if ((await this.settings.get()).botEngine !== 'machines') return;
    await this.engine.run((tx, steps) =>
      this.offers.slotFreed(tx, steps, freed.appointmentId, new Date(), { staffId: freed.staffId, start: freed.startTime, durationMinutes: freed.durationMinutes }),
    );
  }
}
