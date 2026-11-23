import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Appointment } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { attribution } from '../../common/domain/attribution.js';
import { AppointmentWriter } from '../scheduling/appointment.writer.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { TurnCancellation } from '../bot/turn-cancellation.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';
import {
  CANCELLATION_CONFIRMED_MESSAGE,
  manualConfirmMessage,
  RECEIPT_UNREADABLE_MESSAGE,
  depositConfirmedMessage,
  type AppointmentFacts,
} from './customer-messages.rules.js';

/** Staff actions on the booking funnel: deposit, receipt, manual confirmation, cancellation. */
@Injectable()
export class BookingActionsService {
  private readonly logger = new Logger(BookingActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: CustomerMessaging,
    private readonly conversations: ConversationsService,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnCancellation,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly appointments: AppointmentsService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Staff verified the payment screenshot (the one judgment call the flow never delegates to the model): the
   * deposit is received, the booking is confirmed, and a fixed summary goes to the customer.
   */
  async confirmDeposit(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.conversations.withCustomer(conversationId);
    this.messaging.assertWindowOpen(conversation);

    const appointment = await this.active.forBot(conversation.customerId);
    if (!appointment)
      throw domainError(
        404,
        'no_active_appointment',
        'לא נמצא תור פעיל ללקוח הזה לאישור תשלום.',
      );

    await this.writer.transaction((tx) =>
      this.writer.update(
        tx,
        appointment.id,
        { status: 'confirmed', slotConfirmed: true },
        attribution('staff', 'deposit_received_confirmed'),
        { depositPaid: true, conversationHandled: true },
      ),
    );

    const body = depositConfirmedMessage(
      factsOf(appointment),
      (await this.settings.get()).locationText,
    );
    const message = await this.messaging.send(
      { conversationId },
      { type: 'text', body },
      { senderType: 'ai_bot' },
    );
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
    const conversation = await this.conversations.withCustomer(conversationId);
    this.messaging.assertWindowOpen(conversation);
    await this.messaging.send(
      { conversationId },
      { type: 'text', body: RECEIPT_UNREADABLE_MESSAGE },
      { senderType: 'ai_bot' },
    );
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      },
    });
  }

  /** Manual override: locks the appointment and moves the conversation to AWAITING_APPOINTMENT. */
  async confirmBooking(conversationId: string): Promise<void> {
    const conversation = await this.conversations.withCustomer(conversationId);
    const appointment = await this.active.forBot(conversation.customerId);
    if (!appointment)
      throw domainError(
        404,
        'no_active_appointment',
        'לא נמצא תור פעיל ללקוח.',
      );

    await this.writer.transaction((tx) =>
      this.writer.update(
        tx,
        appointment.id,
        { status: 'confirmed' },
        attribution('staff', 'manual_final_booking_confirm'),
        { conversationHandled: true },
      ),
    );
    await this.messaging
      .send(
        { conversationId },
        {
          type: 'text',
          body: manualConfirmMessage((await this.settings.get()).locationText),
        },
        { senderType: 'ai_bot' },
      )
      .catch((error) =>
        this.logger.warn(`failed to send the confirmation: ${String(error)}`),
      );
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

  /** Staff confirms a cancellation the customer asked for: cancels, reopens booking and tells the customer. */
  async confirmCancellation(
    conversationId: string,
    appointmentId?: string,
  ): Promise<void> {
    const conversation = await this.conversations.withCustomer(conversationId);
    const appointment = appointmentId
      ? await this.prisma.appointment.findUnique({
          where: { id: appointmentId },
        })
      : await this.active.forBot(conversation.customerId);
    if (!appointment)
      throw domainError(
        404,
        'no_active_appointment',
        'לא נמצא תור פעיל לביטול.',
      );

    await this.appointments.cancel(appointment.id, {
      ...attribution('staff', 'staff_confirmed_cancel_request'),
      cancelledBy: 'customer',
      conversationHandled: true,
    });
    await this.machine.transition(conversation.id, 'COLLECTING_INFO', {
      actor: 'staff',
      reason: 'staffConfirmCancellation',
      extra: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
        tattooInfo: Prisma.DbNull,
        bookingSessionStartedAt: new Date(),
      },
    });
    this.cancellation.cancelPending(conversationId);
    await this.messaging
      .send(
        { conversationId },
        { type: 'text', body: CANCELLATION_CONFIRMED_MESSAGE },
        { senderType: 'staff' },
      )
      .catch((error) =>
        this.logger.warn(
          `failed to send the cancellation message: ${String(error)}`,
        ),
      );
  }
}

function factsOf(
  a: Appointment & { staff: { name: string } | null },
): AppointmentFacts {
  return {
    startTime: a.startTime,
    staffName: a.staff?.name ?? null,
    kind: a.kind,
    durationMinutes: a.durationMinutes,
    depositAmount: a.depositAmount,
    priceMin: a.priceMin,
    priceMax: a.priceMax,
    tattooDescription: a.tattooDescription,
  };
}
