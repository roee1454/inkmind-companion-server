import { Injectable } from '@nestjs/common';
import type { AppointmentKind } from '../../../generated/prisma/enums.js';
import { bookingLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { attribution } from '../../../platform/history/attribution.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ConversationsService } from '../../conversations/conversations.service.js';
import {
  MessagesService,
  messageMediaPath,
} from '../../conversations/messages/messages.service.js';
import { InquiryProjectService } from '../../projects/inquiry/inquiry-project.service.js';
import { ActiveAppointmentService } from '../active-appointment.service.js';
import {
  AppointmentAvailabilityService,
  type AvailabilityCheckResult,
} from './availability.service.js';
import { AppointmentWriter } from '../appointment-writer.service.js';
import { slotToRange } from './slots.rules.js';

/** Why the hold was refused, from the reason the availability check gave. */
function holdRefusal(
  reason: Exclude<AvailabilityCheckResult['reason'], 'available'>,
): Exclude<CreatePendingHoldResult['status'], 'created' | 'already_pending'> {
  return reason === 'no_working_hours_configured'
    ? 'outside_working_hours'
    : reason;
}

export interface CreatePendingHoldInput {
  customerId: string;
  staffId: string;
  date: string;
  timeSlot: string;
  durationHours: number;
  tattooDescription: string;
  kind: AppointmentKind;
  /**
   * A second booking in the same conversation, for another person (a friend who comes along): it keeps the
   * customer's other pending holds and starts a project of its own instead of replacing and joining them.
   */
  additional?: boolean;
}

export interface CreatePendingHoldResult {
  status:
    | 'created'
    | 'already_pending'
    | 'slot_taken'
    | 'outside_working_hours'
    | 'invalid_staff_id'
    | 'date_in_past'
    | 'studio_closed';
  appointmentId: string | null;
}

/** The bot's hold on a slot: a pending appointment that staff confirm or release. */
@Injectable()
export class AppointmentHoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: AppointmentWriter,
    private readonly availability: AppointmentAvailabilityService,
    private readonly active: ActiveAppointmentService,
    private readonly inquiry: InquiryProjectService,
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
  ) {}

  /**
   * Creates an idempotent pending hold: re-validates the slot on the server with the same check as
   * `check_availability` (working hours and days, other appointments, blocks, closures, Google busy time;
   * never the model's own earlier answer, and never an exception: only staff book outside the rules) and replaces the customer's pending hold for the same project so holds do
   * not leak; a friend's hold from a joint booking is never replaced.
   * Serialized per staff member so two bookings cannot both pass the overlap check.
   */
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
      kind,
      additional = false,
    } = input;
    if (
      (await this.prisma.staff.count({
        where: { id: staffId, active: true },
      })) === 0
    )
      return { status: 'invalid_staff_id', appointmentId: null };
    const { start } = slotToRange(date, timeSlot, durationHours);

    return bookingLock.runExclusive(staffId, async () => {
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId },
      });
      // The customer's own holds join the conversation's project; a friend's has a project of its own, so
      // neither ever counts as, or replaces, the other.
      const ownProject = conversation?.activeProjectId
        ? { projectId: conversation.activeProjectId }
        : {};
      // An identical hold is already pending (for a friend: the same person and piece, by description).
      const exact = await this.prisma.appointment.findFirst({
        where: {
          customerId,
          staffId,
          status: 'pending',
          startTime: start,
          ...(additional ? { tattooDescription } : ownProject),
        },
      });
      if (exact)
        return { status: 'already_pending' as const, appointmentId: exact.id };

      const check = await this.availability.checkAvailability({
        staffId,
        date,
        timeSlot,
        durationHours,
      });
      if (check.reason !== 'available')
        return { status: holdRefusal(check.reason), appointmentId: null };

      // The customer's previous pending hold for the same piece is replaced.
      const previousPending = additional
        ? []
        : await this.prisma.appointment.findMany({
            where: { customerId, status: 'pending', ...ownProject },
          });
      for (const old of previousPending) {
        await this.active
          .cancel(old, {
            actor: 'bot',
            reason: 'hold_replaced',
            cancelledBy: 'system',
          })
          .catch(() => null);
      }

      // Inspiration images sent during THIS booking session.
      let inspirationImages: string[] = [];
      let inspirationMessageIds: string[] = [];
      if (conversation) {
        let sessionStart = conversation.bookingSessionStartedAt;
        if (!sessionStart) {
          const lastClosed = await this.prisma.appointment.findFirst({
            where: { customerId, status: { in: ['completed', 'cancelled'] } },
            orderBy: { updatedAt: 'desc' },
          });
          sessionStart = lastClosed?.updatedAt ?? null;
        }
        const messages = await this.prisma.message.findMany({
          where: {
            conversationId: conversation.id,
            direction: 'inbound',
            mediaKey: { not: null },
            OR: [{ mediaCategory: 'inspiration' }, { mediaCategory: null }],
            ...(sessionStart ? { timestamp: { gte: sessionStart } } : {}),
          },
          orderBy: { timestamp: 'asc' },
        });
        inspirationImages = messages.map((m) => messageMediaPath(m.id));
        inspirationMessageIds = messages.map((m) => m.id);
      }

      // The new hold joins the project the bot is already booking for, or the one of the hold it just
      // replaced; otherwise the writer starts a new project.
      const projectId = additional
        ? null
        : conversation?.activeProjectId ||
          previousPending[0]?.projectId ||
          null;
      const created = await this.prisma.$transaction((tx) =>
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
            isException: false,
            referenceImages: additional ? [] : inspirationImages,
          },
          attribution('bot', 'bot_hold'),
        ),
      );

      if (
        !additional &&
        conversation &&
        conversation.activeProjectId !== created.projectId
      ) {
        await this.conversations
          .setActiveProject(conversation.id, created.projectId)
          .catch(() => null);
      }
      await this.inquiry
        .title(created.projectId, tattooDescription)
        .catch(() => null);
      if (!additional && inspirationMessageIds.length > 0) {
        await this.messages
          .attachToAppointment(inspirationMessageIds, created.id)
          .catch(() => null);
      }
      return { status: 'created' as const, appointmentId: created.id };
    });
  }
}
