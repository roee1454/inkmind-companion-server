import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  HEBREW_DAYS_LONG,
  formatDurationHebrew,
  minutesToTime,
  toYmd,
} from '../../platform/common/time/date-utils.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { attribution } from '../../platform/history/attribution.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { buildPriceQuoteMessages } from '../appointments/price-quote-message.js';
import { BotAppointmentsService } from '../bot/bot-appointments.service.js';
import { TurnRegistry } from '../../domain/conversations/turn-registry.service.js';
import {
  canTransition,
  toConversationState,
} from '../../domain/conversations/conversation-state.rules.js';
import { ConversationStateService } from '../../domain/conversations/conversation-state.service.js';
import { isHealthDeclarationValid } from '../../domain/customers/health-declaration.rules.js';
import { ProjectsService } from '../../domain/projects/projects.service.js';
import { customerCancellationPolicyText } from '../../domain/settings/policy/cancellation-policy.rules.js';
import { ProjectPolicyService } from '../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { GoogleSyncService } from '../google-calendar/google-sync.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import type { SendPriceQuoteDto } from './appointment-actions.dto.js';
import { CustomerMessenger } from '../../domain/whatsapp/customer-messenger.service.js';
import { quoteTargetState } from './price-quote.rules.js';

const BLOCK_REASONS: Record<string, string> = {
  date_in_past: 'המועד החדש כבר עבר.',
  slot_taken: 'המשבצת החדשה תפוסה אצל האמן.',
  outside_working_hours: 'המועד החדש מחוץ לשעות העבודה של האמן.',
  no_working_hours_configured: 'לאמן לא הוגדרו שעות עבודה.',
  invalid_staff_id: 'לתור אין אמן משויך תקין.',
};

/** Pricing an appointment for the customer, and locking a slot by hand. Ported from `appointments.server.ts`. */
@Injectable()
export class QuoteActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly machine: ConversationStateService,
    private readonly cancellation: TurnRegistry,
    private readonly writer: AppointmentWriter,
    private readonly bookings: BotAppointmentsService,
    private readonly googleSync: GoogleSyncService,
    private readonly settings: SettingsService,
    private readonly projectPolicy: ProjectPolicyService,
    private readonly projects: ProjectsService,
  ) {}

  /**
   * Saves the price, deposit and (optionally) a new slot on the appointment, sends the customer the quote
   * and moves the conversation on. Everything that could refuse is checked before anything is sent.
   */
  async sendPriceQuote(
    appointmentId: string,
    dto: SendPriceQuoteDto,
  ): Promise<void> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { customer: true, staff: true },
    });
    if (!appointment)
      throw domainError(404, 'appointment_not_found', 'התור לא נמצא.');
    const customer = appointment.customer;
    if (!customer.phone)
      throw domainError(
        409,
        'conversation_without_phone',
        'לתור הזה אין לקוח עם מספר טלפון תקין.',
      );

    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
      include: { customer: true },
    });
    if (conversation)
      this.messenger.assertWindowOpen(
        conversation,
        'חלון 24 השעות של וואטסאפ נסגר — אי אפשר לשלוח הצעת מחיר עד שהלקוח יכתוב שוב. אפשר להתקשר אליו או להמתין להודעה ממנו.',
      );

    let start = appointment.startTime;
    if (dto.date && dto.timeSlot) {
      const availability = await this.bookings.checkAvailability({
        staffId: appointment.staffId ?? '',
        date: dto.date,
        timeSlot: dto.timeSlot,
        durationHours: (appointment.durationMinutes || 120) / 60,
      });
      const isSameSlot =
        `${toYmd(start)}|${minutesToTime(start.getHours() * 60 + start.getMinutes())}` ===
        `${dto.date}|${dto.timeSlot}`;
      if (!availability.available && !isSameSlot) {
        throw domainError(
          409,
          'quote_slot_unavailable',
          `${BLOCK_REASONS[availability.reason] ?? 'המשבצת החדשה אינה זמינה.'} לשינוי בכל זאת, ערוך את התור דרך היומן.`,
        );
      }
      const [y = 2026, m = 1, d = 1] = dto.date.split('-').map(Number);
      const [hh = 0, mm = 0] = dto.timeSlot.split(':').map(Number);
      start = new Date(y, m - 1, d, hh, mm);
    }

    const isSketch = appointment.type === 'sketch';
    const durationMinutes =
      dto.durationMinutes ??
      (appointment.durationMinutes || (isSketch ? 30 : 120));

    if (
      appointment.status === 'confirmed' ||
      conversation?.state === 'AWAITING_APPOINTMENT'
    )
      throw domainError(
        409,
        'appointment_already_confirmed',
        'התור כבר אושר ונסגר ביומן. לא ניתן לשלוח הצעת מחיר ראשונית לתור סגור.',
      );
    if (!isSketch && (!dto.priceMinIls || !dto.priceMaxIls))
      throw domainError(
        400,
        'price_range_required',
        'יש להזין טווח מחירים תקין (גבוה מ-0) עבור תור לקעקוע.',
      );

    const policy = await this.settings.get();
    const isHealthValid = Boolean(
      appointment.customer.healthDeclarationSigned &&
      isHealthDeclarationValid(
        appointment.customer.healthDeclarationDate?.toISOString() ?? null,
        policy.healthDeclarationValidityMonths ?? 6,
      ),
    );
    const needsHealthDeclaration = !isHealthValid;
    const healthFormUrl = policy.healthDeclarationFormUrl?.trim() || '';
    if (needsHealthDeclaration && !healthFormUrl)
      throw domainError(
        409,
        'health_declaration_url_missing',
        'טרם הוגדר קישור לטופס הצהרת בריאות בהגדרות הסטודיו (הגדרות מדיניות ותפעול).',
      );
    if (!this.gateway.isConfigured()) this.gateway.client(); // throws whatsapp_not_configured before anything is saved

    // Decided before anything is sent: if the conversation cannot take this step, nothing goes out.
    const target = quoteTargetState({
      isSketch,
      hasDeposit: dto.depositAmount > 0,
      isHealthValid,
    });
    if (
      conversation &&
      !canTransition(
        toConversationState(conversation.state),
        target.state,
        'staff',
      )
    )
      throw domainError(
        409,
        'invalid_state_transition',
        'השיחה עם הלקוח נמצאת בשלב שלא מאפשר לשלוח הצעת מחיר. ההודעה לא נשלחה. בדקו את השיחה (אפשר לאפס את שיחת הבוט) ונסו שוב.',
      );

    await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointmentId,
        {
          ...(isSketch ? { type: 'sketch' } : {}),
          priceMin: isSketch ? null : dto.priceMinIls,
          priceMax: isSketch ? null : dto.priceMaxIls,
          depositAmount: dto.depositAmount,
          startTime: start,
          ...(dto.durationMinutes != null
            ? { durationMinutes: dto.durationMinutes }
            : {}),
        },
        attribution('staff', 'price_quote_slot'),
      ),
    );

    const projectPolicy = await this.projectPolicy.resolved();
    // Not sent (an older caller) = one session; null = the artist does not know yet.
    const estimatedSessions = isSketch
      ? null
      : dto.estimatedSessions === undefined
        ? 1
        : dto.estimatedSessions;
    const quoteMessages = buildPriceQuoteMessages({
      isSketch,
      needsHealthDeclaration,
      when: `${HEBREW_DAYS_LONG[start.getDay()]}, ${start.getDate()}.${start.getMonth() + 1} בשעה ${minutesToTime(start.getHours() * 60 + start.getMinutes())}`,
      staffName: appointment.staff?.name || '',
      durationLabel: formatDurationHebrew(durationMinutes),
      priceMin: dto.priceMinIls,
      priceMax: dto.priceMaxIls,
      depositAmount: dto.depositAmount,
      estimatedSessions,
      healingPeriodDays: projectPolicy.healingPeriodDays,
      depositPerSession: projectPolicy.depositPerSession,
      paymentInstructions: policy.paymentInstructions ?? null,
      cancellationPolicyText: customerCancellationPolicyText(
        policy.cancellationCutoffHours ?? 48,
      ),
      healthFormUrl,
    });

    if (conversation) this.cancellation.cancelPending(conversation.id);
    const now = new Date();
    for (const body of quoteMessages) {
      if (conversation) {
        await this.messenger.sendText(conversation, body, {
          senderType: 'ai_bot',
          windowMessage:
            'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הצעת מחיר.',
          failedPrefix: 'שליחת הצעת המחיר נכשלה',
        });
      } else {
        try {
          await this.gateway.client().sendText({ to: customer.phone, body });
        } catch (error) {
          throw this.messenger.failure(
            error,
            'החלון של 24 שעות פג — יש לחכות להודעה חדשה מהלקוח לפני שליחת הצעת מחיר.',
            'שליחת הצעת המחיר נכשלה',
          );
        }
      }
    }

    // The quote belongs to the project (it moves the funnel to "quoted"), recorded only once the message went out.
    // A consultation's details are not a price quote.
    if (!isSketch && appointment.projectId) {
      await this.projects
        .recordQuote(
          appointment.projectId,
          {
            min: dto.priceMinIls,
            max: dto.priceMaxIls,
            estimatedSessions: dto.estimatedSessions,
          },
          now,
        )
        .catch((error: unknown) =>
          console.error(
            `[price-quote] recording the quote on project ${appointment.projectId} failed:`,
            error,
          ),
        );
    }
    if (conversation) {
      if (target.state === 'AWAITING_APPOINTMENT') {
        await this.prisma.$transaction((tx) =>
          this.writer.update(
            tx,
            appointmentId,
            { status: 'confirmed', slotConfirmed: true },
            attribution('staff', 'free_sketch_quote_confirmed'),
          ),
        );
        await this.googleSync.push(appointmentId);
      }
      await this.machine.transition(conversation.id, target.state, {
        actor: 'staff',
        reason: target.reason,
        extra: {
          lastMessageAt: now,
          status:
            target.state === 'AWAIT_PAYMENT' ? 'staff_handling' : 'bot_active',
          isStaffCalled: false,
          staffCallReason: null,
          // The bot's next steps (payment, the next hold) belong to the quoted appointment's project.
          ...(appointment.projectId
            ? { activeProjectId: appointment.projectId }
            : {}),
        },
      });
    }
  }

  /** Locks the slot by hand: the appointment is confirmed and the waiting conversation moves on. */
  async confirmSlot(appointmentId: string): Promise<void> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    if (!appointment)
      throw domainError(404, 'appointment_not_found', 'תור לא נמצא.');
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
    await this.googleSync.push(appointmentId);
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
