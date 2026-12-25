import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { AppointmentMachineState } from '../../../domain/appointments/machine/machine.rules.js';
import { slotMinutes } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { type AppEvents, EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { SlotService } from '../slots/slot.service.js';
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
    private readonly requests: BookingRequestsService,
    private readonly slots: SlotService,
    private readonly teller: CustomerTeller,
    private readonly notifications: NotificationsService,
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
  }

  /** BC-130: staff handed the appointment to another artist, so a customer's open request to move it offers that artist's times. */
  async onArtistChanged(moved: AppEvents['appointment.artist-changed']): Promise<void> {
    if (moved.to) await this.requests.followArtist({ appointmentId: moved.appointmentId }, moved.from, moved.to);
  }

  async onFreed(freed: AppEvents['appointment.slot-freed']): Promise<void> {
    await this.engine.run((tx, steps) =>
      this.offers.slotFreed(tx, steps, freed.appointmentId, new Date(), { staffId: freed.staffId, start: freed.startTime, durationMinutes: freed.durationMinutes }),
    );
    await this.studioCancelled(freed);
  }

  /**
   * A20: staff cancelled for the studio. The customer hears the studio's apology with the artist's nearest
   * free slots after that day, and a request opens at choosing the slot. With another request open the customer
   * still hears the apology, and staff are told that no new time was offered. Sent like a timer message, so a
   * closed 24-hour window tells staff instead.
   */
  private async studioCancelled(freed: AppEvents['appointment.slot-freed']): Promise<void> {
    const a = await this.prisma.appointment.findUnique({ where: { id: freed.appointmentId }, include: { customer: { select: { name: true, conversation: { select: { id: true } } } } } });
    const conversationId = a?.customer.conversation?.id;
    if (!a || a.status !== 'cancelled' || a.cancelledBy !== 'studio' || !conversationId) return;
    const { result: request, steps } = await this.engine.run(async (tx, steps) => {
      steps.push({ entity: 'appointments', id: a.id, event: 'studio_cancelled', from: 'confirmed', to: 'cancelled_by_studio', effects: ['send_studio_apology', 'offer_new_slots'] });
      const r = await this.requests.startAfterStudioCancel(tx, a, conversationId);
      if (r?.state === 'choosing_slot') steps.push({ entity: 'booking_requests', id: r.id, event: 'created', from: r.state, to: r.state, effects: [] });
      return r;
    });
    let offered: Date[] = [];
    if (freed.staffId && request?.state === 'choosing_slot') {
      const dayAfter = new Date(freed.startTime);
      dayAfter.setDate(dayAfter.getDate() + 1);
      dayAfter.setHours(0, 0, 0, 0);
      const minutes = slotMinutes(request.estimate);
      offered = await this.slots.alternatives({ staffId: freed.staffId, start: dayAfter, durationMinutes: minutes, requestId: request.id, customerId: a.customerId }, new Date());
    }
    await this.teller.tell(steps, 'timer', a.customerId, { offered });
    if (!request)
      await this.notifications.create({
        title: 'תור בוטל, בלי הצעה למועד חדש',
        message: `יש ל${a.customer.name || 'לקוח'} בקשה פתוחה אחרת, אז הבוט לא הציע מועד חדש במקום התור שבוטל. כדאי לתאם ישירות.`,
        type: 'warning',
        link: conversationLink(conversationId),
      });
  }
}
