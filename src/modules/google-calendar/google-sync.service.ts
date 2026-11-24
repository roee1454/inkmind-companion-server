import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type {
  Appointment,
  Customer,
  Payment,
  Staff,
} from '../../generated/prisma/client.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import {
  GoogleCalendarApi,
  type CalendarEventInput,
} from '../../integrations/google-calendar/google-calendar.api.js';
import {
  GoogleCredentialsService,
  NotConnectedError,
} from '../../domain/staff/google-credentials.service.js';

type Row = Appointment & {
  customer: Customer;
  payments: Pick<Payment, 'id'>[];
  staff: Staff | null;
};

const FALLBACK_NAME = 'לקוח';

/** What the artist sees in their calendar. */
export function buildEventInput(a: Row): CalendarEventInput {
  const name = a.customer.name || a.customerNameOverride || FALLBACK_NAME;
  const phone = a.customer.phone || a.customerPhoneOverride;
  const durationMinutes = a.durationMinutes || 120;
  const price = a.priceMax ?? a.priceMin;
  const lines = [
    phone ? `טלפון: ${phone}` : null,
    a.tattooDescription ? `תיאור: ${a.tattooDescription}` : null,
    price != null ? `מחיר: ${price} ₪` : null,
    `משך: ${durationMinutes / 60} שעות`,
    a.notes ? `הערות: ${a.notes}` : null,
  ].filter((l): l is string => l !== null);
  return {
    title: `${name} — ${a.kind === 'consultation' ? 'פגישת סקיצה / ייעוץ' : 'תור קעקוע'}`,
    startsAt: a.startTime.toISOString(),
    endsAt: new Date(
      a.startTime.getTime() + durationMinutes * 60_000,
    ).toISOString(),
    description: lines.join('\n'),
  };
}

/**
 * Keeps the artist's Google calendar in step with the appointment: a confirmed appointment whose
 * deposit is settled (or that needs none) is an event; anything else is not. Best effort by design:
 * `push` never throws, a failure marks the appointment `push_failed` and tells staff, and the retry
 * button or the next change tries again.
 */
@Injectable()
export class GoogleSyncService implements OnModuleInit {
  private readonly logger = new Logger(GoogleSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: GoogleCredentialsService,
    private readonly api: GoogleCalendarApi,
    private readonly notifications: NotificationsService,
    private readonly bus: EventBus,
  ) {}

  onModuleInit(): void {
    this.bus.on('appointment.changed', ({ appointmentId }) =>
      this.push(appointmentId),
    );
  }

  async push(appointmentId: string): Promise<void> {
    try {
      const a = await this.prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: {
          customer: true,
          staff: true,
          payments: {
            where: { kind: 'deposit', status: 'verified' },
            select: { id: true },
          },
        },
      });
      if (!a) return;
      const depositSettled =
        a.payments.length > 0 || !(a.depositAmount && a.depositAmount > 0);
      if (a.staffId && a.status === 'confirmed' && depositSettled)
        await this.upsertEvent(a, a.staffId);
      else if (a.googleEventId && a.staffId)
        await this.removeEvent(a, a.staffId);
    } catch (error) {
      this.logger.error(
        `syncing ${appointmentId} failed unexpectedly: ${String(error)}`,
      );
    }
  }

  private async upsertEvent(a: Row, staffId: string): Promise<void> {
    const input = buildEventInput(a);
    try {
      const { accessToken, calendarId } =
        await this.credentials.accessToken(staffId);
      let eventId = a.googleEventId;
      if (eventId) {
        try {
          await this.api.patchEvent(accessToken, calendarId, eventId, input);
        } catch {
          eventId = null; // the event was deleted in Google: make a new one
        }
      }
      eventId ??= await this.api.insertEvent(accessToken, calendarId, input);
      await this.prisma.appointment.update({
        where: { id: a.id },
        data: { googleEventId: eventId, googleSyncStatus: 'synced' },
      });
    } catch (error) {
      await this.failed(a, error);
    }
  }

  /** The failure is visible on the appointment and to staff, not only in a log. */
  private async failed(a: Row, error: unknown): Promise<void> {
    this.logger.error(`Google sync of ${a.id} failed: ${String(error)}`);
    await this.prisma.appointment
      .update({
        where: { id: a.id },
        data: { googleSyncStatus: 'push_failed' },
      })
      .catch(() => null);
    const who = a.customer.name || a.customerNameOverride || FALLBACK_NAME;
    const notConnected =
      error instanceof NotConnectedError ||
      (error instanceof Error && error.message.includes('invalid_grant'));
    await this.notifications
      .create({
        title: 'שגיאת סנכרון ליומן גוגל',
        message: notConnected
          ? `התור של ${who} לא סונכרן ליומן גוגל: ${a.staff?.name || 'מקעקע'} טרם חיבר/ה יומן גוגל או שפג תוקף החיבור.`
          : `הסנכרון ליומן גוגל נכשל עבור התור של ${who}. בדקו את חיבור היומן בהגדרות.`,
        type: 'warning',
        link: '/calendar',
      })
      .catch(() => null);
  }

  private async removeEvent(a: Row, staffId: string): Promise<void> {
    try {
      const { accessToken, calendarId } =
        await this.credentials.accessToken(staffId);
      await this.api.deleteEvent(
        accessToken,
        calendarId,
        a.googleEventId as string,
      );
    } catch (error) {
      this.logger.error(
        `deleting the Google event of ${a.id} failed: ${String(error)}`,
      );
    }
    await this.prisma.appointment.update({
      where: { id: a.id },
      data: { googleEventId: null, googleSyncStatus: null },
    });
  }

  /** When an artist connects: everything upcoming and confirmed becomes an event. */
  async syncAllForStaff(staffId: string): Promise<void> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        staffId,
        status: 'confirmed',
        startTime: { gte: new Date(Date.now() - 24 * 3_600_000) },
      },
      select: { id: true },
    });
    for (const { id } of rows) await this.push(id);
  }

  /** When an artist disconnects: the events we made leave their calendar. */
  async cleanupStaff(staffId: string): Promise<void> {
    const rows = await this.prisma.appointment.findMany({
      where: { staffId, googleEventId: { not: null } },
    });
    for (const row of rows) {
      try {
        const { accessToken, calendarId } =
          await this.credentials.accessToken(staffId);
        await this.api.deleteEvent(
          accessToken,
          calendarId,
          row.googleEventId as string,
        );
      } catch (error) {
        this.logger.error(
          `removing the Google event of ${row.id} on disconnect failed: ${String(error)}`,
        );
      }
      await this.prisma.appointment.update({
        where: { id: row.id },
        data: { googleEventId: null, googleSyncStatus: null },
      });
    }
  }
}
