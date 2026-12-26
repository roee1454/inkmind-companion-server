import type { GoogleSyncStatus } from '../../generated/prisma/enums.js';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  FALLBACK_NAME,
  buildEventInput,
  type SyncedAppointmentRow as Row,
} from './google-event.mapper.js';
import { AppLinksService } from '../../platform/links/app-links.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
import { GoogleCalendarApi } from '../../integrations/google-calendar/google-calendar.api.js';
import {
  GoogleCredentialsService,
  NotConnectedError,
} from '../../domain/staff/google-calendar/google-credentials.service.js';

function isGone(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? error.code
      : undefined;
  return code === 404 || code === 410;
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
    private readonly appointments: AppointmentsService,
    private readonly bus: EventBus,
    private readonly links: AppLinksService,
  ) {}

  onModuleInit(): void {
    this.bus.on('appointment.changed', ({ appointmentId }) =>
      this.push(appointmentId),
    );
    this.bus.on('appointment.engine-moved', async ({ appointmentIds }) => {
      for (const id of appointmentIds) await this.push(id);
    });
    this.bus.on('staff.google-calendar-connected', ({ staffId }) =>
      this.syncAllForStaff(staffId),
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

  /** The manual retry: pushes once more and reports how it ended. */
  async retry(
    appointmentId: string,
  ): Promise<{ ok: boolean; syncStatus: GoogleSyncStatus | null }> {
    if (
      !(await this.prisma.appointment.count({ where: { id: appointmentId } }))
    )
      throw domainError('appointment_not_found');
    await this.push(appointmentId);
    const row = await this.prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      select: { googleSyncStatus: true },
    });
    return {
      ok: row.googleSyncStatus === 'synced',
      syncStatus: row.googleSyncStatus,
    };
  }

  private async upsertEvent(a: Row, staffId: string): Promise<void> {
    const input = buildEventInput(a, this.links.project(a.projectId));
    try {
      const { accessToken, calendarId } =
        await this.credentials.accessToken(staffId);
      let eventId = a.googleEventId;
      if (eventId) {
        try {
          await this.api.patchEvent(accessToken, calendarId, eventId, input);
        } catch (error) {
          // Only "gone" means make a new one; any other failure (network, quota) must not leave a second event behind.
          if (!isGone(error)) throw error;
          eventId = null;
        }
      }
      eventId ??= await this.api.insertEvent(accessToken, calendarId, input);
      await this.appointments.recordGoogleSync(a.id, {
        googleEventId: eventId,
        googleSyncStatus: 'synced',
      });
    } catch (error) {
      await this.failed(a, error);
    }
  }

  /** The failure is visible on the appointment and to staff, not only in a log. */
  private async failed(a: Row, error: unknown): Promise<void> {
    this.logger.error(`Google sync of ${a.id} failed: ${String(error)}`);
    await this.appointments
      .recordGoogleSync(a.id, { googleSyncStatus: 'push_failed' })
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
        about: { customerId: a.customerId, staffIds: [a.staffId] },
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
    await this.appointments.recordGoogleSync(a.id, {
      googleEventId: null,
      googleSyncStatus: null,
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
      await this.appointments.recordGoogleSync(row.id, {
        googleEventId: null,
        googleSyncStatus: null,
      });
    }
  }
}
