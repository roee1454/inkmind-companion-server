import { hasDeposit } from '../../common/domain/deposit.js';
import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type { Appointment } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { attribution } from '../../common/domain/attribution.js';
import { AppointmentWriter } from '../scheduling/appointment.writer.js';
import { TurnCancellation } from '../bot/turn-cancellation.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';
import { customerCancellationPolicyText } from '../settings/policy/cancellation-policy.rules.js';
import { HEALTH_FORM_MISSING_FOR_STAFF } from '../settings/studio-copy.js';
import { SettingsService } from '../settings/settings.service.js';
import { CustomerMessenger } from './customer-messenger.js';
import {
  freeSketchConfirmedMessage,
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
    private readonly cancellation: TurnCancellation,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
  ) {}

  /** Staff confirmed the customer's health declaration: a free sketch is booked, anything else goes on to the deposit. */
  async confirmHealthDeclaration(conversationId: string): Promise<void> {
    this.cancellation.cancelPending(conversationId);
    const conversation = await this.messenger.load(conversationId);
    this.messenger.phoneOf(conversation);
    const now = new Date();

    await this.prisma.customer.update({
      where: { id: conversation.customerId },
      data: { healthDeclarationSigned: true, healthDeclarationDate: now },
    });
    const appointment = await this.active
      .forBot(conversation.customerId)
      .catch(() => null);
    if (appointment) {
      await this.prisma.appointment
        .update({
          where: { id: appointment.id },
          data: { healthDeclarationSigned: true, healthDeclarationDate: now },
        })
        .catch(() => null);
    }

    const isSketch =
      appointment?.kind === 'consultation' ||
      /סקיצה|ייעוץ/i.test(appointment?.tattooDescription ?? '') ||
      appointment?.durationMinutes === 45;
    const isFreeSketch = isSketch && !hasDeposit(appointment ?? {});
    const settings = await this.settings.get();

    const messages: string[] = [];
    let target: 'AWAIT_PAYMENT' | 'AWAITING_APPOINTMENT';
    let reason: string;
    if (isFreeSketch) {
      messages.push(freeSketchConfirmedMessage(settings.locationText));
      target = 'AWAITING_APPOINTMENT';
      reason = 'staffConfirmHealthDeclaration_free_sketch';
      if (appointment) {
        await this.writer
          .transaction((tx) =>
            this.writer.update(
              tx,
              appointment.id,
              { status: 'confirmed', slotConfirmed: true },
              attribution(
                'staff',
                'staff_confirmed_health_declaration_free_sketch',
              ),
              { conversationHandled: true },
            ),
          )
          .catch(() => null);
      }
    } else {
      messages.push(
        ...healthConfirmedMessages({
          appointment: appointment ? factsOf(appointment) : null,
          depositAmount:
            appointment?.depositAmount ?? settings.depositAmount ?? 100,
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
      throw domainError(
        409,
        'health_declaration_url_missing',
        HEALTH_FORM_MISSING_FOR_STAFF,
      );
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
    durationMinutes: a.durationMinutes,
    depositAmount: a.depositAmount,
    priceMin: a.priceMin,
    priceMax: a.priceMax,
    tattooDescription: a.tattooDescription,
  };
}
