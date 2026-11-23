import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  dateTimeLabel,
  timeOfDay,
  toYmd,
} from '../../common/time/date-utils.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Appointment } from '../../generated/prisma/client.js';
import { EventsService } from '../../infra/events/events.service.js';
import { AvailabilityService } from '../scheduling/availability.service.js';
import { AssistantActionStore } from './assistant-action-store.service.js';
import type { McpActionDiff } from './assistant.types.js';

/** The slot an appointment held, as the waitlist needs to see it. */
export type FreedSlot = Pick<
  Appointment,
  'id' | 'staffId' | 'startTime' | 'durationMinutes'
>;

/**
 * Reacts to a freed appointment slot (cancelled or deleted) by looking for a waitlisted customer who
 * would prefer it and, if found, proactively starting a new assistant conversation with the relevant
 * staff member proposing the swap. This is the one place the assistant creates a `pending` action
 * without a staff-initiated turn; everything downstream goes back through the normal approval flow.
 *
 * Owns writes to the assistant's tables and only reads the calendar, so the dependency points from
 * the assistant to the calendar, never the other way.
 */
@Injectable()
export class WaitlistMatcherService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly actions: AssistantActionStore,
    private readonly events: EventsService,
  ) {}

  /** Every cancellation, by staff, the customer, the bot or the lifecycle, frees a slot. */
  onModuleInit(): void {
    this.events.onAppointmentChanged(({ before, after }) =>
      before && before.status !== 'cancelled' && after.status === 'cancelled'
        ? this.matchFreedSlot(before)
        : Promise.resolve(),
    );
  }

  /** Best `watching` entry for a freed slot, or null. Entries with an offer in flight are skipped, so two freed slots close together are never both proposed to one candidate. */
  private async candidate(freed: FreedSlot & { staffId: string }) {
    const entries = await this.prisma.waitlistEntry.findMany({
      where: {
        status: 'watching',
        offeredAppointmentId: null,
        OR: [{ preferredStaffId: null }, { preferredStaffId: freed.staffId }],
      },
      include: { currentAppointment: true, customer: true },
      orderBy: { createdAt: 'asc' },
    });
    const candidates = entries.filter((entry) => {
      const current = entry.currentAppointment;
      if (!current) return false;
      // Only offer something earlier than what they have.
      if (current.startTime <= freed.startTime) return false;
      if (entry.notBefore && entry.notBefore > freed.startTime) return false;
      // Their session has to fit the freed window.
      return current.durationMinutes <= freed.durationMinutes;
    });
    // The soonest original appointment first: that candidate is "closest" to this timeframe already.
    candidates.sort(
      (a, b) =>
        (a.currentAppointment?.startTime.getTime() ?? 0) -
        (b.currentAppointment?.startTime.getTime() ?? 0),
    );
    return candidates[0] ?? null;
  }

  async matchFreedSlot(freed: FreedSlot): Promise<void> {
    // v1 simplification kept from the old server: unassigned appointments are not matched.
    if (!freed.staffId) return;
    const staffId = freed.staffId;
    const candidate = await this.candidate({ ...freed, staffId });
    if (!candidate) return;

    const availability = await this.availability.checkAvailability({
      staffId,
      date: toYmd(freed.startTime),
      timeSlot: timeOfDay(freed.startTime),
      durationHours: freed.durationMinutes / 60,
    });
    // The slot was taken again before we got here: no offer.
    if (!availability.available) return;
    const { customer, currentAppointment } = candidate;
    if (!currentAppointment) return;
    const customerName = customer.name || customer.phone || 'לקוח';

    const diff: McpActionDiff = {
      summary: `הצעת מילוי תור — ${customerName}`,
      rows: [
        {
          label: customerName,
          before: dateTimeLabel(currentAppointment.startTime),
          after: dateTimeLabel(freed.startTime),
        },
      ],
    };
    const body =
      `התפנתה משבצת ב-${dateTimeLabel(freed.startTime)}. ל${customerName} יש תור קיים ל-` +
      `${dateTimeLabel(currentAppointment.startTime)} ` +
      `והוא/היא ברשימת ההמתנה למועד מוקדם יותר. רוצה שאפנה אליו/ה בשאלה אם מעוניינ/ת להעביר את התור למועד הפנוי?`;

    await this.prisma.$transaction(async (tx) => {
      const conversation = await tx.mcpConversation.create({
        data: {
          staffId,
          title: `הצעת מילוי תור — ${customerName}`,
          channel: 'web',
          lastMessageAt: new Date(),
        },
      });
      const message = await tx.mcpMessage.create({
        data: { conversationId: conversation.id, role: 'assistant', body },
      });
      await this.actions.createPending(
        {
          conversationId: conversation.id,
          messageId: message.id,
          toolName: 'offer_waitlist_slot',
          args: { waitlistEntryId: candidate.id, freedAppointmentId: freed.id },
          diff,
        },
        tx,
      );
      await tx.waitlistEntry.update({
        where: { id: candidate.id },
        data: { offeredAppointmentId: freed.id },
      });
    });
  }
}
