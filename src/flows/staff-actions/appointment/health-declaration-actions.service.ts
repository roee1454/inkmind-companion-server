import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { depositDue } from '../../../domain/appointments/appointment.rules.js';
import { CustomerHealthService } from '../../../domain/customers/health/health.service.js';
import { TurnRegistry } from '../../../domain/conversations/turns/registry.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { customerCancellationPolicyText } from '../../../domain/settings/policy/cancellation-policy.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import {
  FREE_SKETCH_CONFIRMED_MESSAGE,
  NO_DEPOSIT_CONFIRMED_MESSAGE,
  healthConfirmedMessages,
  healthLinkReminderMessage,
  type AppointmentFacts,
} from './customer-messages.rules.js';

/** Staff actions on the health declaration step. */
@Injectable()
export class HealthDeclarationActionsService {
  private readonly logger = new Logger(HealthDeclarationActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
    private readonly customerHealth: CustomerHealthService,
    private readonly appointments: AppointmentsService,
  ) {}

  /**
   * Staff confirmed the customer's health declaration: a booking without a deposit is confirmed, anything
   * else goes on to the deposit. Without an appointment to act on nothing is written: staff use the calendar.
   */
  async confirmHealthDeclaration(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    const now = new Date();

    const appointment = await this.active
      .forStaff(conversation.customerId)
      .catch(() => null);
    if (!appointment)
      throw domainError(
        'no_active_appointment',
        'לא נמצא תור פעיל ללקוח הזה לאישור הצהרת הבריאות.',
      );
    await this.customerHealth.markSigned(conversation.customerId, now);
    await this.appointments
      .markHealthDeclarationSigned(appointment.id, now)
      .catch(() => null);

    const settings = await this.settings.get();
    const deposit = depositDue(appointment, settings);
    const messages: string[] = [];
    let target: 'AWAIT_PAYMENT' | 'AWAITING_APPOINTMENT';
    let reason: string;
    if (deposit === 0) {
      const isSketch = appointment.kind === 'consultation';
      messages.push(
        isSketch ? FREE_SKETCH_CONFIRMED_MESSAGE : NO_DEPOSIT_CONFIRMED_MESSAGE,
      );
      target = 'AWAITING_APPOINTMENT';
      reason = isSketch
        ? 'staffConfirmHealthDeclaration_free_sketch'
        : 'staffConfirmHealthDeclaration_no_deposit';
      await this.prisma
        .$transaction((tx) =>
          this.writer.update(
            tx,
            appointment.id,
            { status: 'confirmed', slotConfirmed: true },
            attribution(
              'staff',
              isSketch
                ? 'staff_confirmed_health_declaration_free_sketch'
                : 'staff_confirmed_health_declaration_no_deposit',
            ),
          ),
        )
        .catch(() => null);
    } else {
      messages.push(
        ...healthConfirmedMessages({
          appointment: factsOf(appointment),
          depositAmount: deposit,
          paymentInstructions: settings.paymentInstructions,
          cancellationPolicyText: customerCancellationPolicyText(
            settings.cancellationCutoffHours ?? 48,
          ),
        }),
      );
      target = 'AWAIT_PAYMENT';
      reason = 'staffConfirmHealthDeclaration_await_payment';
    }

    if (this.gateway.isConfigured()) {
      try {
        for (const body of messages)
          await this.messenger.sendText(conversation, body, {
            senderType: 'ai_bot',
          });
      } catch (error) {
        this.logger.warn(
          `failed to send the health declaration messages: ${String(error)}`,
        );
      }
    }
    await this.machine.transition(conversation.id, target, {
      actor: 'staff',
      reason,
      extra: {
        lastMessageAt: now,
        status: target === 'AWAIT_PAYMENT' ? 'staff_handling' : 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      },
    });
  }

  /** Sends the health declaration link again. */
  async resendHealthDeclarationLink(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    const formUrl =
      (await this.settings.get()).healthDeclarationFormUrl?.trim() || '';
    if (!formUrl) {
      throw domainError('health_declaration_url_missing');
    }
    if (this.gateway.isConfigured()) {
      await this.messenger
        .sendText(conversation, healthLinkReminderMessage(formUrl), {
          senderType: 'ai_bot',
        })
        .catch((error) =>
          this.logger.warn(
            `failed to resend the health declaration link: ${String(error)}`,
          ),
        );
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
