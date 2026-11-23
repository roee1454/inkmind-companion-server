import { HttpException, Injectable, Logger } from '@nestjs/common';
import { attribution } from '../../common/domain/attribution.js';
import type {
  Appointment,
  Conversation,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { BotTurnControl } from '../bot/bot-turn-control.js';
import { handoffFor } from '../conversation-state/conversation-handoff.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { windowOpen } from '../conversations/whatsapp-window.rules.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';
import { conversationLink } from '../notifications/notifications.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { appointmentFacts } from '../scheduling/appointment-facts.js';
import { AppointmentWriter } from '../scheduling/appointment.writer.js';
import { customerCancellationPolicyText } from '../settings/policy/cancellation-policy.rules.js';
import { SettingsService } from '../settings/settings.service.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';
import {
  healthReceivedMessages,
  isFreeSketch,
} from './health-received.rules.js';

export interface MessageDelivery {
  channel: 'whatsapp' | 'none';
  type: 'free_text' | 'window_closed_alert' | 'whatsapp_unconfigured';
  success: boolean;
  error?: string;
}

/** Who reports the declaration: the Google Form (the customer filled it) or staff confirming it by hand. */
export type DeclarationSource = 'form' | 'staff';

const BY_SOURCE = {
  form: { actor: 'system', reason: 'google_form_health_declaration' },
  staff: { actor: 'staff', reason: 'staff_confirmed_health_declaration' },
} as const;

type AppointmentWithStaff = Appointment & { staff?: { name: string } | null };

/**
 * A health declaration arrived (the form was submitted, or staff confirmed it): a free sketch is booked, any
 * other booking moves on to the deposit, and the customer is told on WhatsApp, or staff are when the 24-hour
 * window is closed. The one place that knows these rules.
 */
@Injectable()
export class HealthDeclarationCompletion {
  private readonly logger = new Logger(HealthDeclarationCompletion.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messaging: CustomerMessaging,
    private readonly machine: ConversationStateService,
    private readonly turns: BotTurnControl,
    private readonly writer: AppointmentWriter,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async complete(input: {
    conversation: Conversation;
    appointment: AppointmentWithStaff | null;
    source: DeclarationSource;
    customerName: string;
  }): Promise<{
    delivery: MessageDelivery;
    appointment: AppointmentWithStaff | null;
  }> {
    const { conversation, source } = input;
    const { actor, reason } = BY_SOURCE[source];
    this.turns.cancel(conversation.id);

    const freeSketch = isFreeSketch(input.appointment);
    let appointment = input.appointment;
    if (freeSketch && input.appointment) {
      const { id, staff } = input.appointment;
      const { after } = await this.writer.transaction((tx) =>
        this.writer.update(
          tx,
          id,
          { status: 'confirmed', slotConfirmed: true },
          attribution(actor, `${reason}_free_sketch`),
          { conversationHandled: true },
        ),
      );
      appointment = { ...after, staff };
    }

    const target = freeSketch ? 'AWAITING_APPOINTMENT' : 'AWAIT_PAYMENT';
    await this.machine.transition(conversation.id, target, {
      actor,
      reason: freeSketch ? `${reason}_free_sketch_confirmed` : reason,
      extra: handoffFor(target),
    });

    return {
      delivery: await this.tell({ ...input, appointment, freeSketch }),
      appointment,
    };
  }

  private async tell(input: {
    conversation: Conversation;
    appointment: AppointmentWithStaff | null;
    freeSketch: boolean;
    customerName: string;
  }): Promise<MessageDelivery> {
    const { conversation } = input;
    if (!this.gateway.isConfigured())
      return { channel: 'none', type: 'whatsapp_unconfigured', success: false };
    if (!windowOpen(conversation)) return this.windowClosedAlert(input);

    const settings = await this.settings.get();
    const bodies = healthReceivedMessages({
      appointment: input.appointment
        ? appointmentFacts(input.appointment)
        : null,
      freeSketch: input.freeSketch,
      depositAmount:
        input.appointment?.depositAmount ?? settings.depositAmount ?? 100,
      paymentInstructions: settings.paymentInstructions,
      cancellationPolicyText: customerCancellationPolicyText(
        settings.cancellationCutoffHours ?? 48,
      ),
      locationText: settings.locationText,
    });
    try {
      for (const body of bodies)
        await this.messaging.send(
          { conversationId: conversation.id },
          { type: 'text', body },
          { senderType: 'ai_bot' },
        );
      return { channel: 'whatsapp', type: 'free_text', success: true };
    } catch (error) {
      this.logger.error(
        `delivering the health declaration messages for conversation ${conversation.id} failed: ${String(error)}`,
      );
      const code =
        error instanceof HttpException
          ? (error.getResponse() as { code?: string }).code
          : undefined;
      if (code === 'whatsapp_window_closed')
        return this.windowClosedAlert(input);
      return {
        channel: 'whatsapp',
        type: 'free_text',
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async windowClosedAlert(input: {
    conversation: Conversation;
    customerName: string;
  }): Promise<MessageDelivery> {
    await this.notifications
      .create({
        title: 'הצהרת בריאות נקלטה (חלון 24 שעות סגור)',
        message: `הצהרת בריאות מולאה על ידי ${input.customerName}, אך חלון 24 השעות סגור. באפשרותך לפנות בוואטסאפ ווב.`,
        type: 'warning',
        link: conversationLink(input.conversation.id),
      })
      .catch(() => null);
    return { channel: 'whatsapp', type: 'window_closed_alert', success: true };
  }
}
