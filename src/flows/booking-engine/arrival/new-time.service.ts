import { Injectable } from '@nestjs/common';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { slotMinutes } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { triggerSent } from '../../../domain/projects/lifecycle-trigger.rules.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { SlotService } from '../slots/slot.service.js';

/** A no-show marked later than this is the studio tidying its calendar: the customer hears nothing. */
const NO_SHOW_OFFER_MS = 24 * 3_600_000;

/**
 * A new time in place of an appointment that did not take place: the customer hears why, with the artist's nearest free
 * slots after that day, and a request opens at choosing the slot. With another request open the customer still hears
 * it, and staff are told that no new time was offered. Sent like a timer message, so a closed 24-hour window tells
 * staff instead.
 */
@Injectable()
export class NewTimeOffers {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly appointments: AppointmentsService,
    private readonly requests: BookingRequestsService,
    private readonly slots: SlotService,
    private readonly teller: CustomerTeller,
    private readonly notifications: NotificationsService,
  ) {}

  /** A20: staff cancelled for the studio. `freed`: the slot it held. */
  async afterStudioCancel(appointmentId: string, freed: { staffId: string | null; startTime: Date }): Promise<void> {
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (a?.status !== 'cancelled' || a.cancelledBy !== 'studio') return;
    await this.offer(a, freed, { event: 'studio_cancelled', to: 'cancelled_by_studio', effects: ['send_studio_apology', 'offer_new_slots'] }, 'תור בוטל, בלי הצעה למועד חדש');
  }

  /** BC-188: staff marked that the customer did not come. Said once for an appointment, also when it is marked again. */
  async afterNoShow(appointmentId: string, now = new Date()): Promise<void> {
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (a?.status !== 'no_show' || a.startTime > now || now.getTime() - a.startTime.getTime() > NO_SHOW_OFFER_MS) return;
    if (triggerSent(a.lifecycleSent, 'no_show_offer')) return;
    await this.appointments.recordLifecycleSent(a.id, 'no_show_offer', now);
    await this.offer(a, a, { event: 'missed', to: 'no_show', effects: ['send_no_show', 'offer_new_slots'] }, 'הלקוח לא הגיע, בלי הצעה למועד חדש');
  }

  private async offer(a: Appointment, held: { staffId: string | null; startTime: Date }, step: Pick<EngineStep, 'event' | 'to' | 'effects'>, notOffered: string): Promise<void> {
    const customer = await this.prisma.customer.findUniqueOrThrow({ where: { id: a.customerId }, select: { name: true, conversation: { select: { id: true } } } });
    const conversationId = customer.conversation?.id;
    if (!conversationId) return;
    const { result: request, steps } = await this.engine.run(async (tx, steps) => {
      steps.push({ entity: 'appointments', id: a.id, from: 'confirmed', ...step });
      const r = await this.requests.startAgain(tx, a, conversationId);
      if (r?.state === 'choosing_slot') steps.push({ entity: 'booking_requests', id: r.id, event: 'created', from: r.state, to: r.state, effects: [] });
      return r;
    });
    let offered: Date[] = [];
    if (held.staffId && request?.state === 'choosing_slot') {
      const dayAfter = new Date(held.startTime);
      dayAfter.setDate(dayAfter.getDate() + 1);
      dayAfter.setHours(0, 0, 0, 0);
      offered = await this.slots.alternatives({ staffId: held.staffId, start: dayAfter, durationMinutes: slotMinutes(request.estimate), requestId: request.id, customerId: a.customerId }, new Date());
    }
    await this.teller.tell(steps, 'timer', a.customerId, { offered });
    if (!request)
      await this.notifications.create({
        title: notOffered,
        message: `יש ל${customer.name || 'לקוח'} בקשה פתוחה אחרת, אז הבוט לא הציע מועד חדש. כדאי לתאם ישירות.`,
        type: 'warning',
        link: conversationLink(conversationId),
      });
  }
}
