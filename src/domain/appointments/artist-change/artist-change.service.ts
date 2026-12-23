import { Injectable } from '@nestjs/common';
import type { Appointment } from '../../../generated/prisma/client.js';
import type { AppointmentStatus } from '../../../generated/prisma/enums.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import {
  formatStudioDate,
  formatStudioTime,
} from '../../../platform/common/time/studio-time.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { AppointmentAvailabilityService } from '../availability/availability.service.js';
import {
  artistCalendarMatters,
  artistChangeNotice,
  artistConflictText,
} from './artist-change.rules.js';

/** The appointment as it will stand with the new artist. */
export interface HandedOver {
  status: AppointmentStatus;
  startTime: Date;
  durationMinutes: number | null;
  isException: boolean;
}

/**
 * Whether another artist can take an appointment. The app checks the artist's hours and calendar before
 * it asks; the assistant and any other client do not, so the server checks for all of them.
 */
@Injectable()
export class ArtistChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AppointmentAvailabilityService,
    private readonly settings: SettingsService,
  ) {}

  /** The artist exists and still works here. */
  async artist(staffId: string): Promise<{ id: string; name: string }> {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true, name: true, active: true },
    });
    if (!staff) throw domainError('staff_not_found');
    if (!staff.active)
      throw domainError(
        'staff_inactive',
        `אי אפשר להעביר ל${staff.name}: המשתמש אינו פעיל בסטודיו.`,
      );
    return staff;
  }

  /** Why the artist is not free for the appointment, in words for staff; null when free or when it no longer matters. */
  async conflict(
    appointment: HandedOver,
    artist: { id: string; name: string },
    now = new Date(),
  ): Promise<string | null> {
    if (!artistCalendarMatters(appointment, now)) return null;
    const start = appointment.startTime;
    const check = await this.availability.checkAvailability({
      staffId: artist.id,
      date: toYmd(start),
      timeSlot: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
      durationHours: (appointment.durationMinutes || 120) / 60,
    });
    if (
      check.available ||
      check.reason === 'available' ||
      check.reason === 'date_in_past' ||
      check.reason === 'invalid_staff_id'
    )
      return null;
    return artistConflictText(check.reason, artist.name);
  }

  /** 409 with the reason unless the artist is free; an appointment staff mark as an exception is taken as it is. */
  async assertCanTake(appointment: HandedOver, staffId: string): Promise<void> {
    const conflict = await this.conflict(appointment, await this.artist(staffId));
    if (conflict)
      throw domainError(
        'artist_not_available',
        `${conflict} אפשר להעביר בכל זאת כחריגה.`,
      );
  }

  /** What the team is told once the appointment has changed hands: when it is, who had it and who has it now. */
  async notice(
    before: Pick<Appointment, 'staffId'>,
    after: Pick<Appointment, 'staffId' | 'startTime'>,
    customerName: string,
  ): Promise<{ title: string; message: string }> {
    const ids = [before.staffId, after.staffId].filter(
      (id): id is string => id !== null,
    );
    const staff = await this.prisma.staff.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    const nameOf = (id: string | null) =>
      staff.find((s) => s.id === id)?.name ?? null;
    const { timezone } = await this.settings.get();
    return artistChangeNotice({
      customerName,
      date: formatStudioDate(after.startTime, timezone),
      time: formatStudioTime(after.startTime, timezone),
      from: nameOf(before.staffId),
      to: nameOf(after.staffId),
    });
  }
}
