import { Injectable } from '@nestjs/common';
import { attribution } from '../../common/domain/attribution.js';
import { bookingLock } from '../../common/concurrency/keyed-lock.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { slotToRange } from '../scheduling/availability.rules.js';
import type { SlotRejection } from '../scheduling/availability.types.js';
import { AvailabilityService } from '../scheduling/availability.service.js';
import { AppointmentWriter } from '../scheduling/appointment.writer.js';
import { messageMediaPath } from '../whatsapp/webhook/inbound-message.service.js';
import { InquiryProjectService } from './inquiry-project.service.js';

export interface CreatePendingHoldInput {
  customerId: string;
  staffId: string;
  date: string;
  timeSlot: string;
  durationHours: number;
  tattooDescription: string;
  /** Defaults to a session. */
  kind?: AppointmentKind;
  allowException?: boolean;
}

export interface CreatePendingHoldResult {
  status: 'created' | 'already_pending' | 'slot_taken' | SlotRejection;
  appointmentId: string | null;
}

/**
 * The pending hold the bot places on a slot while the customer decides. The slot is re-validated on
 * the server (never trusting the model's own earlier `check_availability`), and a customer's earlier
 * pending hold is replaced so holds do not leak. Serialized per artist, so two bookings cannot both
 * pass the overlap check.
 */
@Injectable()
export class BotHoldService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly appointments: AppointmentsService,
    private readonly writer: AppointmentWriter,
    private readonly inquiry: InquiryProjectService,
  ) {}

  async createPendingHold(
    input: CreatePendingHoldInput,
  ): Promise<CreatePendingHoldResult> {
    const {
      customerId,
      staffId,
      date,
      timeSlot,
      durationHours,
      tattooDescription,
      kind = 'session',
      allowException = false,
    } = input;
    const rejection = await this.availability.rejectionOf(
      staffId,
      date,
      timeSlot,
    );
    if (rejection) return { status: rejection, appointmentId: null };
    const { start } = slotToRange(date, timeSlot, durationHours);

    return bookingLock.runExclusive(staffId, async () => {
      const exact = await this.prisma.appointment.findFirst({
        where: { customerId, staffId, status: 'pending', startTime: start },
      });
      if (exact)
        return { status: 'already_pending' as const, appointmentId: exact.id };

      if (
        !allowException &&
        (await this.availability.isSlotTaken(
          staffId,
          date,
          timeSlot,
          durationHours,
        ))
      )
        return { status: 'slot_taken' as const, appointmentId: null };

      const previousPending = await this.prisma.appointment.findMany({
        where: { customerId, status: 'pending' },
      });
      for (const old of previousPending) {
        await this.appointments
          .cancel(old.id, {
            ...attribution('bot', 'hold_replaced'),
            cancelledBy: 'system',
          })
          .catch(() => null);
      }

      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId },
      });
      const inspiration = conversation
        ? await this.inspirationSentThisSession(conversation)
        : [];

      // The new hold joins the project the bot is already booking for, or the one of the hold it just
      // replaced; otherwise the writer starts a new project.
      const projectId =
        conversation?.activeProjectId || previousPending[0]?.projectId || null;
      const created = await this.writer.transaction((tx) =>
        this.writer.create(
          tx,
          {
            projectId,
            customerId,
            staffId,
            startTime: start,
            durationMinutes: Math.round(durationHours * 60),
            kind,
            tattooDescription,
            source: 'ai_bot',
            isException: allowException,
            referenceImages: inspiration.map((m) => messageMediaPath(m.id)),
          },
          attribution('bot', 'bot_hold'),
        ),
      );

      if (conversation && conversation.activeProjectId !== created.projectId) {
        await this.prisma.conversation
          .update({
            where: { id: conversation.id },
            data: { activeProjectId: created.projectId },
          })
          .catch(() => null);
      }
      if (created.projectId) {
        await this.inquiry
          .title(created.projectId, tattooDescription)
          .catch(() => null);
      }
      if (inspiration.length > 0) {
        await this.prisma.message
          .updateMany({
            where: {
              id: { in: inspiration.map((m) => m.id) },
              appointmentId: null,
            },
            data: { appointmentId: created.id },
          })
          .catch(() => null);
      }
      return { status: 'created' as const, appointmentId: created.id };
    });
  }

  /** Inspiration images the customer sent during THIS booking session, oldest first. */
  private async inspirationSentThisSession(conversation: {
    id: string;
    customerId: string;
    bookingSessionStartedAt: Date | null;
  }) {
    let sessionStart = conversation.bookingSessionStartedAt;
    if (!sessionStart) {
      const lastClosed = await this.prisma.appointment.findFirst({
        where: {
          customerId: conversation.customerId,
          status: { in: ['completed', 'cancelled'] },
        },
        orderBy: { updatedAt: 'desc' },
      });
      sessionStart = lastClosed?.updatedAt ?? null;
    }
    return this.prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        direction: 'inbound',
        mediaKey: { not: null },
        OR: [{ mediaCategory: 'inspiration' }, { mediaCategory: null }],
        ...(sessionStart ? { timestamp: { gte: sessionStart } } : {}),
      },
      orderBy: { timestamp: 'asc' },
    });
  }
}
