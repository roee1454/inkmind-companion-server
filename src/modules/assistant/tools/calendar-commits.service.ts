import type { Appointment } from '../../../generated/prisma/client.js';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import type { PaymentMethod } from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { CloseSessionService } from '../../../domain/appointments/close-session.service.js';
import { TimeBlocksService } from '../../../domain/time-blocks/time-blocks.service.js';
import { AppointmentAvailabilityService } from '../../../domain/appointments/appointment-availability.service.js';

/** Outside the artist's hours or on a closed day: the owner may knowingly book it as an exception. */
const EXCEPTION_BYPASSABLE_REASONS = new Set([
  'outside_working_hours',
  'studio_closed',
]);

/** A local date and time as an instant (the process zone is the studio's). */
export const instant = (date: string, timeSlot: string): string => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const [h = 0, min = 0] = timeSlot.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};

/**
 * Runs the calendar mutations the assistant proposed, as the approving staff member, through the
 * same services the Companion uses, so the assistant can never do what that role could not.
 */
@Injectable()
export class CalendarCommitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AppointmentAvailabilityService,
    private readonly appointments: AppointmentsService,
    private readonly closing: CloseSessionService,
    private readonly blocks: TimeBlocksService,
  ) {}

  async commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string> {
    if (toolName === 'reschedule_appointment') {
      const { appointmentId, newDate, newTimeSlot, allowException } = args as {
        appointmentId: string;
        newDate: string;
        newTimeSlot: string;
        allowException?: boolean;
      };
      const appointment = await this.prisma.appointment.findUniqueOrThrow({
        where: { id: appointmentId },
      });
      const availability = await this.assertSlot(
        appointment.staffId,
        newDate,
        newTimeSlot,
        (appointment.durationMinutes || 120) / 60,
        allowException,
        'לא ניתן להעביר את התור לשם.',
      );
      await this.appointments.update(
        appointmentId,
        {
          startTime: instant(newDate, newTimeSlot),
          allowException: !availability.available,
        },
        actor,
        'mcp_assistant',
      );
      return 'התור הועבר בהצלחה.';
    }

    if (toolName === 'cancel_appointment') {
      const { appointmentId, reason } = args as {
        appointmentId: string;
        reason?: string;
      };
      await this.appointments.update(
        appointmentId,
        { status: 'cancelled' },
        actor,
        reason || 'בוטל ע״י עוזר ה-MCP',
      );
      return 'התור בוטל בהצלחה.';
    }

    if (toolName === 'create_appointment') {
      const {
        customerId,
        staffId,
        date,
        timeSlot,
        durationMinutes,
        tattooDescription,
        status,
        allowException,
      } = args as {
        customerId: string;
        staffId: string;
        date: string;
        timeSlot: string;
        durationMinutes: number;
        tattooDescription?: string;
        status: 'pending' | 'confirmed';
        allowException?: boolean;
      };
      const availability = await this.assertSlot(
        staffId,
        date,
        timeSlot,
        durationMinutes / 60,
        allowException,
        'לא ניתן לקבוע את התור.',
      );
      await this.appointments.create({
        customerId,
        staffId,
        startTime: instant(date, timeSlot),
        durationMinutes,
        kind: 'session',
        status,
        tattooDescription: tattooDescription || undefined,
        allowException: !availability.available,
      });
      return 'התור נקבע בהצלחה.';
    }

    if (toolName === 'mark_appointment_status') {
      const { appointmentId, status } = args as {
        appointmentId: string;
        status: 'confirmed' | 'no_show' | 'cancelled' | 'completed';
      };
      const appointment = await this.prisma.appointment.findUniqueOrThrow({
        where: { id: appointmentId },
      });
      this.assertNotSessionCompletion(appointment, status);
      await this.appointments.update(
        appointmentId,
        { status },
        actor,
        'mcp_assistant',
      );
      return 'סטטוס התור עודכן בהצלחה.';
    }

    if (toolName === 'close_session') {
      const {
        appointmentId,
        finalPrice,
        chargeWaived,
        payments,
        completesProject,
      } = args as {
        appointmentId: string;
        finalPrice?: number;
        chargeWaived?: boolean;
        payments?: Array<{ method: PaymentMethod; amount: number }>;
        completesProject?: boolean;
      };
      const finance = await this.closing.closeSession(
        appointmentId,
        {
          finalPrice: finalPrice ?? null,
          chargeWaived: Boolean(chargeWaived),
          payments: payments ?? [],
          completesProject: Boolean(completesProject),
        },
        actor,
      );
      return `הסשן נסגר בהצלחה. יתרת הפרויקט לתשלום: ₪${finance.balance.due}.`;
    }

    if (toolName === 'block_artist_time') {
      const { staffId, date, timeSlot, durationHours, reason } = args as {
        staffId: string;
        date: string;
        timeSlot: string;
        durationHours: number;
        reason?: string;
      };
      const startTime = instant(date, timeSlot);
      const block = await this.blocks.create(
        {
          staffId,
          startTime,
          endTime: new Date(
            new Date(startTime).getTime() + durationHours * 3_600_000,
          ).toISOString(),
          reason: reason || 'חסימת זמן סטודיו',
        },
        actor,
      );
      const clash =
        block.conflictingAppointments > 0
          ? ` שימו לב: יש ${block.conflictingAppointments} תורים קיימים בטווח, והם לא הוזזו.`
          : '';
      return `נחסם זמן בהצלחה ביומן עבור ${date} בשעה ${timeSlot}.${clash}`;
    }

    throw new Error(`Unknown calendar action: ${toolName}`);
  }

  /** Throws unless the slot is free, or the owner knowingly allowed an exception to hours or a closed day. */
  async assertSlot(
    staffId: string | null,
    date: string,
    timeSlot: string,
    durationHours: number,
    allowException: boolean | undefined,
    suffix: string,
  ) {
    const availability = await this.availability.checkAvailability({
      staffId: staffId ?? '',
      date,
      timeSlot,
      durationHours,
    });
    if (
      !availability.available &&
      !(allowException && EXCEPTION_BYPASSABLE_REASONS.has(availability.reason))
    )
      throw new Error(
        `המשבצת המבוקשת אינה זמינה (${availability.reason}) — ${suffix}`,
      );
    return availability;
  }

  assertNotSessionCompletion(
    appointment: Pick<Appointment, 'kind'>,
    status: string,
  ): void {
    if (status === 'completed' && appointment.kind !== 'consultation')
      throw new Error(
        'לא ניתן לסמן סשן קעקוע כהושלם בעדכון סטטוס רגיל. יש להשתמש בכלי close_session כדי להזין מחיר סופי ותקבולים.',
      );
  }
}
