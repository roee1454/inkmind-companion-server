import { Injectable } from '@nestjs/common';
import { messageMediaPath } from '../../domain/conversations/messages.service.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { toYmd, minutesToTime } from '../../platform/common/time/date-utils.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Appointment } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { isHealthDeclarationValid } from '../../domain/customers/health-declaration.rules.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import type { AppointmentSummaryResultDto } from './conversation-actions.dto.js';
import { CustomerMessenger } from '../../domain/whatsapp/customer-messenger.service.js';

/** The appointment behind the thread's one-click actions, and tagging a message's file. */
@Injectable()
export class AppointmentSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messenger: CustomerMessenger,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
  ) {}

  /** The full payload behind the one-click actions: which appointment is being priced or approved. */
  async appointmentSummary(
    conversationId: string,
  ): Promise<AppointmentSummaryResultDto> {
    const conversation = await this.messenger.load(conversationId);
    const settings = await this.settings.get();
    const appointment = await this.active.forBot(conversation.customerId);
    const customer = conversation.customer;

    if (!appointment) {
      if (conversation.state === 'WANTS_TO_BOOK') {
        const sketch = await this.prisma.appointment.findFirst({
          where: {
            customerId: customer.id,
            kind: 'consultation',
            status: 'completed',
          },
          orderBy: { updatedAt: 'desc' },
          include: { staff: true },
        });
        if (sketch) {
          const [withDeposit] = await this.active.withDeposit([sketch]);
          return { summary: this.summaryOf(withDeposit, null, null, true) };
        }
      }
      return { summary: null };
    }
    return {
      summary: this.summaryOf(
        appointment,
        customer,
        isHealthDeclarationValid(
          customer.healthDeclarationDate?.toISOString() ?? null,
          settings.healthDeclarationValidityMonths,
        ) && customer.healthDeclarationSigned,
        false,
      ),
    };
  }

  private summaryOf(
    a: Appointment & { staff: { name: string } | null; depositPaid: boolean },
    customer: {
      healthDeclarationDate: Date | null;
      healthDeclarationUrl: string | null;
      healthDeclarationAnswers: Prisma.JsonValue;
      medicalNotes: string | null;
      allergies: string | null;
    } | null,
    customerHealthValid: boolean | null,
    pastSketch: boolean,
  ) {
    const isSketch = a.kind === 'consultation';
    const answers = (a.healthDeclarationAnswers ??
      customer?.healthDeclarationAnswers ??
      null) as Record<string, unknown> | null;
    const date =
      a.healthDeclarationDate ?? customer?.healthDeclarationDate ?? null;
    return {
      id: a.id,
      status: pastSketch ? 'completed' : a.status || 'pending',
      type: isSketch ? ('sketch' as const) : ('tattoo' as const),
      tattooDescription: a.tattooDescription || '',
      staffName: a.staff?.name || null,
      date: toYmd(a.startTime),
      timeSlot: minutesToTime(
        a.startTime.getHours() * 60 + a.startTime.getMinutes(),
      ),
      durationMinutes: a.durationMinutes || (isSketch ? 30 : 120),
      priceMinIls: pastSketch ? null : a.priceMin,
      priceMaxIls: pastSketch ? null : a.priceMax,
      depositAmount: a.depositAmount,
      depositPaid: a.depositPaid,
      slotConfirmed: pastSketch ? true : a.slotConfirmed,
      healthDeclarationSigned: Boolean(
        a.healthDeclarationSigned || customerHealthValid,
      ),
      healthDeclarationDate: date?.toISOString() ?? null,
      healthDeclarationFileUrl:
        a.healthDeclarationUrl ?? customer?.healthDeclarationUrl ?? null,
      medicalNotes: customer?.medicalNotes ?? null,
      healthDeclarationAnswers: answers,
      allergies: customer?.allergies ?? null,
      paymentReceiptUrl: a.paymentReceiptUrl,
      referenceImages: Array.isArray(a.referenceImages)
        ? (a.referenceImages as string[])
        : [],
      createdAt: a.createdAt.toISOString(),
    };
  }

  /** Tags a message's file as inspiration or a receipt, and files it under the customer's current appointment. */
  async setMediaCategory(
    messageId: string,
    category: 'inspiration' | 'verification' | null,
  ): Promise<void> {
    const message = await this.prisma.message
      .update({
        where: { id: messageId },
        data: { mediaCategory: category },
        include: { conversation: true },
      })
      .catch(() => {
        throw domainError(404, 'message_not_found', 'ההודעה לא נמצאה.');
      });
    if (!message.mediaKey) return;
    const appointment = await this.active
      .forBot(message.conversation.customerId)
      .catch(() => null);
    if (!appointment) return;
    const url = messageMediaPath(message.id);
    if (category === 'verification') {
      await this.prisma.appointment
        .update({
          where: { id: appointment.id },
          data: { paymentReceiptUrl: url },
        })
        .catch(() => null);
    } else if (category === 'inspiration') {
      const current = Array.isArray(appointment.referenceImages)
        ? (appointment.referenceImages as string[])
        : [];
      if (!current.includes(url)) {
        await this.prisma.appointment
          .update({
            where: { id: appointment.id },
            data: { referenceImages: [...current, url] },
          })
          .catch(() => null);
      }
    }
  }
}
