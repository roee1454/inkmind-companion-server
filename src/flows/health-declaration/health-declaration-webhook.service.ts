import { HttpException, Injectable, Logger } from '@nestjs/common';
import type {
  Appointment,
  Conversation,
  Customer,
  Prisma,
} from '../../generated/prisma/client.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { AppointmentWriter } from '../../domain/appointments/appointment-writer.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import { ConversationStateService } from '../../domain/conversations/state/state.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { TurnRegistry } from '../../domain/conversations/turns/registry.service.js';
import { CustomerHealthService } from '../../domain/customers/health/health.service.js';
import { conversationLink } from '../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { CustomerMessenger } from '../../domain/whatsapp/customer-messenger.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import {
  healthDeclarationMessages,
  isWindowOpen,
} from './health-declaration-messages.rules.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { extractMedicalAlerts } from './health-alerts.rules.js';
import { toHealthFiling } from './health-filing.rules.js';
import type { NormalizedHealthPayload } from './health-submission.rules.js';

export interface HealthDeclarationResult {
  customerId: string;
  appointmentId: string | null;
  conversationId: string | null;
  stateTransitioned: boolean;
  messageDelivery: {
    channel: 'whatsapp' | 'none';
    type: 'free_text' | 'window_closed_alert' | 'whatsapp_unconfigured';
    success: boolean;
    error?: string;
  };
}

type AppointmentWithStaff = Appointment & { staff?: { name: string } | null };

@Injectable()
export class HealthDeclarationWebhookService {
  private readonly logger = new Logger(HealthDeclarationWebhookService.name);

  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly customers: CustomerHealthService,
    private readonly appointments: AppointmentsService,
    private readonly conversations: ConversationsService,
    private readonly bus: EventBus,
  ) {}

  async process(
    payload: NormalizedHealthPayload,
  ): Promise<HealthDeclarationResult> {
    const flagged = extractMedicalAlerts({ answers: payload.rawAnswers, medicalNotes: payload.medicalConditions, allergies: payload.allergies }).some(
      (a) => a.severity !== 'info',
    );
    // B-03: under the engine a flagged declaration waits for staff before the customer counts as signed.
    const engine = (await this.settings.get()).botEngine === 'machines';
    const customer = await this.customers.file({ ...toHealthFiling(payload), flagged: engine && flagged });

    // The active booking, else the latest appointment that is not cancelled.
    let appointment: AppointmentWithStaff | null =
      await this.active.forHealthDeclaration(customer.id);
    if (appointment)
      appointment = await this.appointments.recordHealthDeclaration(
        appointment.id,
        {
          signedAt: new Date(payload.submittedAt),
          url: payload.formUrl || null,
          answers: payload.rawAnswers as Prisma.InputJsonValue,
        },
      );

    const conversation = await this.conversations.findByCustomer(customer.id);
    let stateTransitioned = false;
    let delivery: HealthDeclarationResult['messageDelivery'] = {
      channel: 'none',
      type: 'whatsapp_unconfigured',
      success: false,
    };

    // The new engine moves its own health form on the event below; the old flow stands down then.
    const legacy = (await this.settings.get()).botEngine === 'legacy';
    if (legacy && conversation?.state === 'AWAIT_HEALTH_NOTICE' && appointment) {
      const result = await this.advance(
        conversation,
        customer,
        appointment,
        payload,
      );
      stateTransitioned = true;
      delivery = result.delivery;
      appointment = result.appointment;
      await this.notifications
        .create({
          title: 'הצהרת בריאות מולאה',
          message: `הצהרת בריאות נקלטה בהצלחה עבור ${payload.name}.`,
          type: 'success',
          link: '/calendar',
        })
        .catch(() => null);
    } else if (legacy) {
      // ZERO messages to the customer: the conversation is not waiting for this.
      await this.notifications
        .create({
          title: 'הצהרת בריאות נקלטה (ללא שינוי סטטוס)',
          message: `הצהרת בריאות מולאה על ידי ${payload.name}, אך השיחה אינה ממתינה להצהרה (${conversation?.state || 'ללא שיחה'}). לא נשלחה הודעה ללקוח.`,
          type: 'info',
          link: appointment ? '/calendar' : '/customers',
        })
        .catch(() => null);
    }

    await this.bus.publish('health-form.filed', {
      customerId: customer.id,
      token: payload.token ?? null,
      flagged,
      signedAt: new Date(payload.submittedAt),
      answers: payload.rawAnswers,
    });

    return {
      customerId: customer.id,
      appointmentId: appointment?.id ?? null,
      conversationId: conversation?.id ?? null,
      stateTransitioned,
      messageDelivery: delivery,
    };
  }

  private async advance(
    conversation: Conversation,
    customer: Customer,
    appointment: AppointmentWithStaff,
    payload: NormalizedHealthPayload,
  ) {
    const isFreeSketch =
      appointment.kind === 'consultation' &&
      !(appointment.depositAmount && appointment.depositAmount > 0);
    let current = appointment;
    if (isFreeSketch) {
      current = {
        ...(await this.appointments.confirmFreeConsultation(appointment.id)),
        staff: appointment.staff,
      };
      await this.machine.transition(conversation.id, 'AWAITING_APPOINTMENT', {
        actor: 'system',
        reason:
          'google_form_health_declaration_submitted_free_sketch_confirmed',
      });
    } else {
      await this.machine.transition(conversation.id, 'AWAIT_PAYMENT', {
        actor: 'system',
        reason: 'google_form_health_declaration_submitted',
        extra: { status: 'staff_handling' },
      });
    }
    return {
      delivery: await this.tell(
        conversation,
        customer,
        current,
        isFreeSketch,
        payload,
      ),
      appointment: current,
    };
  }

  private async tell(
    conversation: Conversation,
    customer: Customer,
    appointment: AppointmentWithStaff,
    isFreeSketch: boolean,
    payload: NormalizedHealthPayload,
  ): Promise<HealthDeclarationResult['messageDelivery']> {
    if (!this.gateway.isConfigured())
      return { channel: 'none', type: 'whatsapp_unconfigured', success: false };
    this.cancellation.cancelPending(conversation.id);
    const windowAlert = async (): Promise<
      HealthDeclarationResult['messageDelivery']
    > => {
      await this.notifications
        .create({
          title: 'הצהרת בריאות נקלטה (חלון 24 שעות סגור)',
          message: `הצהרת בריאות מולאה על ידי ${payload.name}, אך חלון 24 השעות סגור. באפשרותך לפנות בוואטסאפ ווב.`,
          type: 'warning',
          link: conversationLink(conversation.id),
        })
        .catch(() => null);
      return {
        channel: 'whatsapp',
        type: 'window_closed_alert',
        success: true,
      };
    };
    if (!isWindowOpen(conversation, Date.now())) return windowAlert();

    const messages = healthDeclarationMessages({
      kind: appointment.kind,
      isFreeSketch,
      startTime: appointment.startTime,
      staffName: appointment.staff?.name ?? null,
      durationMinutes: appointment.durationMinutes,
      depositAmount: appointment.depositAmount,
      priceMin: appointment.priceMin,
      priceMax: appointment.priceMax,
      settings: await this.settings.get(),
    });
    try {
      const loaded = await this.messenger.load(conversation.id);
      for (const body of messages)
        await this.messenger.sendText(loaded, body, { senderType: 'ai_bot' });
      await this.conversations.touchLastMessage(conversation.id);
      if (isFreeSketch) await this.writer.announceChanged(appointment.id);
      return { channel: 'whatsapp', type: 'free_text', success: true };
    } catch (error) {
      this.logger.error(
        `delivering the health declaration messages to ${customer.phone} failed: ${String(error)}`,
      );
      const code =
        error instanceof HttpException
          ? (error.getResponse() as { code?: string }).code
          : undefined;
      if (code === 'whatsapp_window_closed') return windowAlert();
      return {
        channel: 'whatsapp',
        type: 'free_text',
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
