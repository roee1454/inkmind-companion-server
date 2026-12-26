import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { AppointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { type AppEvents, EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { NewTimeOffers } from '../arrival/new-time.service.js';
import { TimerScheduler } from '../timers/scheduler.service.js';
import { WaitlistOffers } from '../waitlist/offers.service.js';

/** Where a status staff set in the app leaves the appointment, as the machines see it. */
const ENDED: Partial<Record<string, AppointmentMachineState>> = { cancelled: 'cancelled_by_studio', completed: 'completed', no_show: 'no_show' };

/**
 * Staff cancel, close and mark no-shows in the app, outside the engine. The deposit and the health form
 * still hear it (D9: a verified deposit waits to be settled; D10: applied on completion), a freed slot
 * is offered to the waitlist, a customer who lost their appointment or missed it is offered a new time, and a conversation staff took gets its reminder timer.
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
    private readonly requests: BookingRequestsService,
    private readonly newTimes: NewTimeOffers,
  ) {}

  onModuleInit(): void {
    this.bus.on('appointment.changed', ({ appointmentId }) => this.onChanged(appointmentId));
    this.bus.on('appointment.slot-freed', (freed) => this.onFreed(freed));
    this.bus.on('appointment.artist-changed', (moved) => this.onArtistChanged(moved));
    this.bus.on('conversation.control-moved', (moved) => this.onControl(moved));
  }

  /** C3: a conversation staff took in the app gets the engine's timers, as if the engine had moved it. */
  async onControl(moved: AppEvents['conversation.control-moved']): Promise<void> {
    await this.timers.afterCommit([{ entity: 'conversations', id: moved.conversationId, event: moved.event, from: moved.from, to: moved.to, effects: [] }]);
  }

  async onChanged(appointmentId: string): Promise<void> {
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (a) await this.prisma.$transaction((tx) => this.requests.followTerms(tx, a));
    // An appointment staff confirmed or moved in the app gets the engine's reminders for its time, as the old
    // lifecycle reminders did for every confirmed appointment (a timer for an old time goes stale).
    if (a?.status === 'confirmed') {
      await this.timers.afterCommit([{ entity: 'appointments', id: appointmentId, event: 'changed_in_app', from: 'held', to: 'confirmed', effects: [] }]);
      return;
    }
    const to = a && ENDED[a.status];
    if (!to) return;
    await this.engine.run(async (tx, steps) => {
      await this.engine.reactTo(tx, steps, appointmentId, to);
      // The after-session timers (A23, A24) start from this step; their times come from the row, so a later edit sets the same ones.
      if (to === 'completed') steps.push({ entity: 'appointments', id: appointmentId, event: 'completed_in_app', from: 'confirmed', to: 'completed', effects: [] });
    });
    if (to === 'no_show') await this.newTimes.afterNoShow(appointmentId);
  }

  /** BC-130: staff handed the appointment to another artist, so a customer's open request to move it offers that artist's times. */
  async onArtistChanged(moved: AppEvents['appointment.artist-changed']): Promise<void> {
    if (moved.to) await this.requests.followArtist({ appointmentId: moved.appointmentId }, moved.from, moved.to);
  }

  async onFreed(freed: AppEvents['appointment.slot-freed']): Promise<void> {
    await this.engine.run((tx, steps) =>
      this.offers.slotFreed(tx, steps, freed.appointmentId, new Date(), { staffId: freed.staffId, start: freed.startTime, durationMinutes: freed.durationMinutes }),
    );
    await this.newTimes.afterStudioCancel(freed.appointmentId, freed);
  }
}
