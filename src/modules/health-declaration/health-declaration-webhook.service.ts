import { Injectable } from '@nestjs/common';
import {
  extractPhoneCandidates,
  toCanonicalE164Phone,
} from '../../common/phone/phone.js';
import type {
  Appointment,
  Customer,
  Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import {
  extractSourceFromSurveyAnswer,
  isSurveySourceQuestion,
} from '../customers/attribution.rules.js';
import type { CustomerSource } from '../customers/customer-source.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  HealthDeclarationCompletion,
  type MessageDelivery,
} from './health-declaration-completion.service.js';
import type { NormalizedHealthPayload } from './health-submission.js';

export interface HealthDeclarationResult {
  customerId: string;
  appointmentId: string | null;
  conversationId: string | null;
  stateTransitioned: boolean;
  messageDelivery: MessageDelivery;
}

type AppointmentWithStaff = Appointment & { staff?: { name: string } | null };

/**
 * A submitted Google Form: the customer is found or created and their medical notes updated; when the
 * conversation is waiting for exactly this declaration the booking moves on (a free sketch is booked,
 * anything else goes to the deposit) and the customer is told on WhatsApp. In every other case no
 * message goes to the customer and staff are told instead.
 */
@Injectable()
export class HealthDeclarationWebhookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly completion: HealthDeclarationCompletion,
    private readonly active: ActiveAppointmentService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Looks the customer up across the phone formats a form can hold, then by exact name. */
  async findCustomer(phone: string, name?: string): Promise<Customer | null> {
    const candidates = extractPhoneCandidates(phone);
    const byPhone = await this.prisma.customer.findFirst({
      where: {
        OR: [
          { phone: { in: candidates } },
          { whatsappChatId: { in: candidates } },
        ],
      },
    });
    if (byPhone) return byPhone;
    return name && name.trim().length >= 2
      ? this.prisma.customer.findFirst({ where: { name: name.trim() } })
      : null;
  }

  private surveySource(
    payload: NormalizedHealthPayload,
  ): CustomerSource | null {
    for (const [key, value] of Object.entries(payload.rawAnswers ?? {})) {
      if (!isSurveySourceQuestion(key)) continue;
      const detected = extractSourceFromSurveyAnswer(value);
      if (detected !== 'unknown') return detected;
    }
    return null;
  }

  private async upsertCustomer(
    payload: NormalizedHealthPayload,
  ): Promise<Customer> {
    const notes =
      payload.notes ||
      [
        payload.idNumber ? `ת.ז: ${payload.idNumber}` : '',
        payload.medicalConditions
          ? `מצב רפואי: ${payload.medicalConditions}`
          : '',
        payload.medications ? `תרופות: ${payload.medications}` : '',
        payload.allergies ? `אלרגיות: ${payload.allergies}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    const signed = {
      healthDeclarationSigned: true,
      healthDeclarationDate: new Date(payload.submittedAt),
      healthDeclarationAnswers: payload.rawAnswers as Prisma.InputJsonValue,
    };
    const source = this.surveySource(payload);
    const existing = await this.findCustomer(payload.phone, payload.name);
    if (!existing) {
      const phone = toCanonicalE164Phone(payload.phone);
      return this.prisma.customer.create({
        data: {
          name: payload.name,
          phone,
          whatsappChatId: phone,
          source: source || 'google_form',
          ...signed,
          healthDeclarationUrl: payload.formUrl || null,
          allergies: payload.allergies || null,
          medicalNotes: notes,
        },
      });
    }
    const placeholderSource =
      !existing.source ||
      ['unknown', 'whatsapp', 'google_form'].includes(existing.source);
    return this.prisma.customer.update({
      where: { id: existing.id },
      data: {
        ...signed,
        healthDeclarationUrl: payload.formUrl || existing.healthDeclarationUrl,
        allergies: payload.allergies || existing.allergies,
        medicalNotes: [existing.medicalNotes, notes]
          .filter(Boolean)
          .join('\n---\n'),
        ...(source && placeholderSource ? { source } : {}),
      },
    });
  }

  async process(
    payload: NormalizedHealthPayload,
  ): Promise<HealthDeclarationResult> {
    const customer = await this.upsertCustomer(payload);

    // The active booking, else the latest appointment that is not cancelled.
    const appointment: AppointmentWithStaff | null =
      (await this.active.forBot(customer.id)) ??
      (await this.prisma.appointment.findFirst({
        where: { customerId: customer.id, status: { not: 'cancelled' } },
        orderBy: { startTime: 'desc' },
        include: { staff: true },
      }));
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });

    if (conversation?.state === 'AWAIT_HEALTH_NOTICE' && appointment) {
      const done = await this.completion.complete({
        conversation,
        appointment,
        source: 'form',
        customerName: payload.name,
      });
      await this.notifications
        .create({
          title: 'הצהרת בריאות מולאה',
          message: `הצהרת בריאות נקלטה בהצלחה עבור ${payload.name}.`,
          type: 'success',
          link: '/calendar',
        })
        .catch(() => null);
      return {
        customerId: customer.id,
        appointmentId: done.appointment?.id ?? appointment.id,
        conversationId: conversation.id,
        stateTransitioned: true,
        messageDelivery: done.delivery,
      };
    }
    // ZERO messages to the customer: the conversation is not waiting for this.
    await this.notifications
      .create({
        title: 'הצהרת בריאות נקלטה (ללא שינוי סטטוס)',
        message: `הצהרת בריאות מולאה על ידי ${payload.name}, אך השיחה אינה ממתינה להצהרה (${conversation?.state || 'ללא שיחה'}). לא נשלחה הודעה ללקוח.`,
        type: 'info',
        link: appointment ? '/calendar' : '/customers',
      })
      .catch(() => null);
    return {
      customerId: customer.id,
      appointmentId: appointment?.id ?? null,
      conversationId: conversation?.id ?? null,
      stateTransitioned: false,
      messageDelivery: {
        channel: 'none',
        type: 'whatsapp_unconfigured',
        success: false,
      },
    };
  }
}
