import { Injectable, Logger } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import {
  extractPhoneCandidates,
  toCanonicalE164Phone,
} from '../../platform/common/phone/phone.js';
import {
  formatDurationHebrew,
  HEBREW_DAYS_LONG,
} from '../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../platform/common/time/time-intervals.js';
import type {
  Appointment,
  Conversation,
  Customer,
  Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { attribution } from '../../platform/history/attribution.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { TurnRegistry } from '../../domain/conversations/turn-registry.service.js';
import { CustomerMessenger } from '../../domain/whatsapp/customer-messenger.service.js';
import { ConversationStateService } from '../../domain/conversations/conversation-state.service.js';
import { GoogleSyncService } from '../google-calendar/google-sync.service.js';
import {
  extractSourceFromSurveyAnswer,
  isSurveySourceQuestion,
} from '../../domain/customers/attribution.rules.js';
import type { CustomerSource } from '../../domain/customers/customer-source.rules.js';
import { conversationLink } from '../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { customerCancellationPolicyText } from '../../domain/settings/policy/cancellation-policy.rules.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import type { NormalizedHealthPayload } from './health-submission.js';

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

const LOCATION_LINE =
  '📍 איפה: שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!';
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A submitted Google Form: the customer is found or created and their medical notes updated; when the
 * conversation is waiting for exactly this declaration the booking moves on (a free sketch is booked,
 * anything else goes to the deposit) and the customer is told on WhatsApp. In every other case no
 * message goes to the customer and staff are told instead.
 */
@Injectable()
export class HealthDeclarationWebhookService {
  private readonly logger = new Logger(HealthDeclarationWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly writer: AppointmentWriter,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly googleSync: GoogleSyncService,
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
    let appointment:
      (Appointment & { staff?: { name: string } | null }) | null =
      await this.active.forBot(customer.id).catch(() => null);
    appointment ??= await this.prisma.appointment.findFirst({
      where: { customerId: customer.id, status: { not: 'cancelled' } },
      orderBy: { startTime: 'desc' },
      include: { staff: true },
    });
    if (appointment)
      appointment = await this.prisma.appointment.update({
        where: { id: appointment.id },
        data: {
          healthDeclarationSigned: true,
          healthDeclarationDate: new Date(payload.submittedAt),
          healthDeclarationUrl: payload.formUrl || null,
          healthDeclarationAnswers: payload.rawAnswers as Prisma.InputJsonValue,
        },
        include: { staff: true },
      });

    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });
    let stateTransitioned = false;
    let delivery: HealthDeclarationResult['messageDelivery'] = {
      channel: 'none',
      type: 'whatsapp_unconfigured',
      success: false,
    };

    if (conversation?.state === 'AWAIT_HEALTH_NOTICE' && appointment) {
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
    } else {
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
    appointment: Appointment & { staff?: { name: string } | null },
    payload: NormalizedHealthPayload,
  ) {
    const isFreeSketch =
      appointment.type === 'sketch' &&
      !(appointment.depositAmount && appointment.depositAmount > 0);
    let current = appointment;
    if (isFreeSketch) {
      await this.prisma.$transaction((tx) =>
        this.writer.update(
          tx,
          appointment.id,
          { status: 'confirmed', slotConfirmed: true },
          attribution('system', 'health_declaration_free_sketch'),
        ),
      );
      current = {
        ...(await this.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        })),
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

  /** Whether the 24-hour window is open: by the stored expiry, else by the last message, and open when nothing says otherwise. */
  private windowOpen(conversation: Conversation): boolean {
    const expires = conversation.whatsappWindowExpiresAt?.getTime();
    const last = conversation.lastMessageAt?.getTime() ?? 0;
    const recent = Boolean(last && Date.now() - last < DAY_MS);
    const expired = Boolean(expires && expires <= Date.now());
    return Boolean(
      (expires && expires > Date.now()) || (!expired && recent) || !expires,
    );
  }

  private async tell(
    conversation: Conversation,
    customer: Customer,
    appointment: Appointment & { staff?: { name: string } | null },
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
    if (!this.windowOpen(conversation)) return windowAlert();

    const messages = await this.messagesFor(appointment, isFreeSketch);
    try {
      const loaded = await this.messenger.load(conversation.id);
      for (const body of messages)
        await this.messenger.sendText(loaded, body, { senderType: 'ai_bot' });
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: new Date() },
      });
      if (isFreeSketch) await this.googleSync.push(appointment.id);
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

  private async messagesFor(
    appointment: Appointment & { staff?: { name: string } | null },
    isFreeSketch: boolean,
  ): Promise<string[]> {
    const start = appointment.startTime;
    const whenLine = `🗓 מועד: יום ${HEBREW_DAYS_LONG[start.getDay()] || 'ראשון'}, ${start.getDate()}.${start.getMonth() + 1} בשעה ${minutesToTimeString(start.getHours() * 60 + start.getMinutes())}${appointment.staff ? ` אצל ${appointment.staff.name}` : ''}`;
    if (isFreeSketch)
      return [
        [
          'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅',
          '',
          'פגישת הייעוץ מאושרת ביומן:',
          whenLine,
          '⏱ משך משוער: עד שעה',
          LOCATION_LINE,
          '',
          'נשלח לך תזכורת מסודרת לפני המפגש. מחכים לראותך! ✨',
        ].join('\n'),
      ];
    const settings = await this.settings.get();
    const depositAmount =
      appointment.depositAmount ?? settings.depositAmount ?? 100;
    const durationLabel =
      appointment.type === 'sketch'
        ? 'עד שעה'
        : formatDurationHebrew(appointment.durationMinutes || 120);
    const { priceMin, priceMax } = appointment;
    const priceRange =
      priceMin && priceMax
        ? priceMin === priceMax
          ? `₪${priceMin}`
          : `₪${priceMin}–${priceMax}`
        : '';
    return [
      [
        'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅',
        '',
        'הנה סיכום פרטי התור לשריון:',
        whenLine,
        `⏱ משך משוער: ${durationLabel}.`,
        priceRange ? `💰 מחיר משוער: ${priceRange}.` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      [
        `לשריון סופי של התור יש להעביר מקדמה על סך ₪${depositAmount}:`,
        settings.paymentInstructions
          ? `\n📲 לתשלום (ביט / PayBox / העברה):\n${settings.paymentInstructions}`
          : '',
        `\n📌 ${customerCancellationPolicyText(settings.cancellationCutoffHours ?? 48)}`,
        '\nרק שולחים כאן צילום מסך של האסמכתה ונועלים את התור רשמית! 🙌',
      ]
        .filter(Boolean)
        .join('\n'),
    ];
  }
}
