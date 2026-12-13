import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { TurnRegistry } from '../../../domain/conversations/turns/registry.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { stateAfterStaffCancellation } from '../../../domain/conversations/state/after-cancellation.rules.js';
import { toConversationState } from '../../../domain/conversations/state/state.rules.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import {
  CANCELLATION_CONFIRMED_MESSAGE,
  MANUAL_CONFIRM_MESSAGE,
  RECEIPT_UNREADABLE_MESSAGE,
  depositConfirmedMessage,
  type AppointmentFacts,
} from './customer-messages.rules.js';

const WINDOW_CLOSED_SUMMARY =
  'חלון 24 השעות של וואטסאפ נסגר — אי אפשר לשלוח את הודעת הסיכום עד שהלקוח יכתוב שוב. אפשר להתקשר אליו או להמתין להודעה ממנו.';

/** Staff actions on the booking funnel: deposit, receipt, manual confirmation, locking a slot, cancellation. */
@Injectable()
export class BookingActionsService {
  private readonly logger = new Logger(BookingActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly conversations: ConversationsService,
  ) {}

  /**
   * Staff verified the payment screenshot (the one judgment call the flow never delegates to the model): the
   * deposit is received, the booking is confirmed, and a fixed summary goes to the customer.
   */
  async confirmDeposit(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    this.messenger.assertWindowOpen(conversation, WINDOW_CLOSED_SUMMARY);

    const appointment = await this.active.forStaff(conversation.customerId);
    if (!appointment) throw domainError('no_active_appointment');

    await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointment.id,
        { status: 'confirmed', slotConfirmed: true },
        attribution('staff', 'deposit_received_confirmed'),
        { depositPaid: true },
      ),
    );
    await this.writer.announceChanged(appointment.id);

    const body = depositConfirmedMessage(factsOf(appointment));
    const message = await this.messenger.sendText(conversation, body, {
      senderType: 'ai_bot',
      windowMessage:
        'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הודעת הסיכום.',
      failedPrefix: 'שליחת הודעת הסיכום נכשלה',
    });
    await this.machine.transition(conversation.id, 'AWAITING_APPOINTMENT', {
      actor: 'staff',
      reason: 'deposit_received_confirmed',
      extra: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
        lastMessageAt: message.timestamp,
      },
    });
  }

  /** The receipt could not be read: asks for a new one and hands back to the bot. No state change. */
  async rejectReceipt(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    this.messenger.assertWindowOpen(
      conversation,
      'חלון 24 השעות של וואטסאפ נסגר — אי אפשר לשלוח הודעה עד שהלקוח יכתוב שוב.',
    );
    await this.messenger.sendText(conversation, RECEIPT_UNREADABLE_MESSAGE, {
      senderType: 'ai_bot',
    });
    await this.conversations.handBackToBot(conversationId);
  }

  /** Manual override: locks the appointment and moves the conversation to AWAITING_APPOINTMENT. */
  async confirmBooking(conversationId: string): Promise<void> {
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    const appointment = await this.active.forStaff(conversation.customerId);
    if (!appointment)
      throw domainError('no_active_appointment', 'לא נמצא תור פעיל ללקוח.');

    await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointment.id,
        { status: 'confirmed' },
        attribution('staff', 'manual_final_booking_confirm'),
      ),
    );
    await this.writer.announceChanged(appointment.id);
    if (this.gateway.isConfigured()) {
      await this.messenger
        .sendText(conversation, MANUAL_CONFIRM_MESSAGE, {
          senderType: 'ai_bot',
        })
        .catch((error) =>
          this.logger.warn(`failed to send the confirmation: ${String(error)}`),
        );
    }
    await this.machine.transition(conversation.id, 'AWAITING_APPOINTMENT', {
      actor: 'staff',
      reason: 'manualFinalBookingConfirm',
      extra: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      },
    });
  }

  /**
   * Staff confirms a cancellation the customer asked for: cancels and tells the customer. Booking reopens,
   * unless the conversation is about another of the customer's bookings, which keeps its step.
   */
  async confirmCancellation(
    conversationId: string,
    appointmentId?: string,
  ): Promise<void> {
    const conversation = await this.messenger.load(conversationId);
    const appointment = appointmentId
      ? await this.active.forBot(conversation.customerId, appointmentId)
      : await this.active.forStaff(conversation.customerId);
    if (!appointment)
      throw domainError('no_active_appointment', 'לא נמצא תור פעיל לביטול.');

    await this.active.cancel(appointment, {
      actor: 'staff',
      reason: 'staff_confirmed_cancel_request',
      cancelledBy: 'customer',
    });
    const others = await this.active.activeAppointments(
      conversation.customerId,
    );
    const next = stateAfterStaffCancellation({
      state: toConversationState(conversation.state),
      cancelled: appointment.status === 'pending' ? 'pending' : 'confirmed',
      otherUpcoming: others.length,
      otherPending: others.filter((a) => a.status === 'pending').length,
    });
    await this.machine.transition(conversation.id, next.state, {
      actor: 'staff',
      reason: 'staffConfirmCancellation',
      extra: {
        status: next.status,
        isStaffCalled: false,
        staffCallReason: null,
        ...(next.reopen
          ? { tattooInfo: Prisma.DbNull, bookingSessionStartedAt: new Date() }
          : {}),
      },
    });
    this.cancellation.cancelPending(conversationId);
    if (this.gateway.isConfigured() && conversation.customer.phone) {
      await this.messenger
        .sendText(conversation, CANCELLATION_CONFIRMED_MESSAGE, {
          senderType: 'staff',
        })
        .catch((error) =>
          this.logger.warn(
            `failed to send the cancellation message: ${String(error)}`,
          ),
        );
    }
  }

  /** Locks the slot by hand: the appointment is confirmed and the waiting conversation moves on. */
  async confirmSlot(appointmentId: string): Promise<void> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    if (!appointment)
      throw domainError('appointment_not_found', 'תור לא נמצא.');
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: appointment.customerId },
    });
    if (conversation) this.cancellation.cancelPending(conversation.id);

    await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointmentId,
        { status: 'confirmed', slotConfirmed: true },
        attribution('staff', 'confirm_slot'),
      ),
    );
    await this.writer.announceChanged(appointmentId);
    if (conversation) {
      await this.machine.transition(conversation.id, 'AWAITING_APPOINTMENT', {
        actor: 'staff',
        reason: 'confirmSlot_staff_final_lock',
        extra: {
          status: 'bot_active',
          isStaffCalled: false,
          staffCallReason: null,
        },
      });
    }
  }
}

function factsOf(
  a: Appointment & { staff: { name: string } | null },
): AppointmentFacts {
  return {
    startTime: a.startTime,
    staffName: a.staff?.name ?? null,
    kind: a.kind,
    durationMinutes: a.durationMinutes ?? 0,
    depositAmount: a.depositAmount,
    priceMin: a.priceMin,
    priceMax: a.priceMax,
    tattooDescription: a.tattooDescription,
  };
}
