import { Injectable } from '@nestjs/common';
import {
  addDays,
  fromYmd,
  minutesToTime,
  toYmd,
} from '../../../platform/common/time/date-utils.js';
import {
  calculateFreeIntervals,
  checkSlotAvailability,
  timeStringToMinutes,
  type TimeInterval,
} from '../../../platform/common/time/time-intervals.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ClosuresService } from '../../closures/closures.service.js';
import { parseWorkHours } from '../../staff/staff.rules.js';
import { GoogleBusyService } from './google-busy.service.js';
import { STUDIO_EVENT_MARK } from '../../../integrations/google-calendar/google-calendar.api.js';
import {
  DAYS_HEBREW,
  blockAsAppointment,
  blockEntry,
  blockSegmentsOf,
  daySummary,
  freeSlotsOfDay,
  readyToUseProposal,
  recommendedSlots,
  slotIsInPast,
  slotToRange,
  toScheduleEntry,
  type AvailableDaySlots,
  type ScheduleEntry,
} from './slots.rules.js';

/** A booking that is pending or confirmed. */
const ACTIVE = ['pending', 'confirmed'] as const;

export interface AvailabilityCheckResult {
  available: boolean;
  isException?: boolean;
  reason:
    | 'available'
    | 'outside_working_hours'
    | 'slot_taken'
    | 'no_working_hours_configured'
    | 'invalid_staff_id'
    | 'date_in_past'
    | 'studio_closed';
  suggestedPhrasing?: string;
  alternativeSlots?: string[];
}

export interface AvailableSlotsResult {
  artistName: string;
  durationHours: number;
  availableDays: AvailableDaySlots[];
  readyToUseProposal: string;
  totalSlotsFound: number;
  bookedAppointments: ScheduleEntry[];
  workingHours: Array<{ day: string; startTime: string; endTime: string }>;
}

/**
 * When an artist can take an appointment: working hours, other appointments, time blocks, closures
 * and the artist's personal Google events. A bot turn has no staff session, so this is read-only and
 * takes the staff member as a parameter.
 */
@Injectable()
export class AppointmentAvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly closures: ClosuresService,
    private readonly google: GoogleBusyService,
  ) {}

  private blocksIn(staffId: string, from: Date, to: Date) {
    return this.prisma.timeBlock.findMany({
      where: { staffId, startTime: { lte: to }, endTime: { gt: from } },
    });
  }

  private async blockSegments(staffId: string, from: Date, to: Date) {
    return blockSegmentsOf(await this.blocksIn(staffId, from, to), from, to);
  }

  /**
   * What fills the artist's day: active appointments and time blocks. A block comes back shaped like
   * an appointment, clipped to the window (a block may span days), so every availability rule below
   * treats it the same way: it is simply busy.
   */
  private async dayAppointments(
    staffId: string,
    from: Date,
    to: Date,
    withBlocks = true,
  ) {
    const [appointments, blocks] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          staffId,
          status: { in: [...ACTIVE] },
          startTime: { gte: from, lte: to },
        },
        orderBy: { startTime: 'asc' },
      }),
      withBlocks ? this.blocksIn(staffId, from, to) : [],
    ]);
    const asAppointments = blocks.map((b) =>
      blockAsAppointment(b, staffId, from, to),
    );
    return [...appointments, ...asAppointments].sort(
      (a, b) => a.startTime.getTime() - b.startTime.getTime(),
    );
  }

  /**
   * Whether the artist's Google Calendar and the studio's records disagree about a time (Roee, 2026-12-20: the only
   * calendar question the bot hands to staff): the connected calendar could not be read, or it holds a studio event
   * there with no active appointment behind it (a booking the database lost, or a cancellation never removed).
   */
  async calendarDisagreement(staffId: string, start: Date, minutes: number): Promise<'unreadable' | 'orphan_event' | null> {
    const end = new Date(start.getTime() + minutes * 60_000);
    const { connected, events } = await this.google.read(staffId, start.toISOString(), end.toISOString());
    if (!connected) return null;
    if (events === null) return 'unreadable';
    const studio = events.filter((e) => e.status !== 'cancelled' && e.extendedProperties?.private?.[STUDIO_EVENT_MARK] && e.id);
    if (!studio.length) return null;
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const known = await this.prisma.appointment.findMany({ where: { staffId, status: { in: [...ACTIVE] }, startTime: { gte: dayStart, lt: dayEnd } }, select: { googleEventId: true } });
    const ids = new Set(known.flatMap((a) => (a.googleEventId ? [a.googleEventId] : [])));
    return studio.some((e) => !ids.has(e.id!)) ? 'orphan_event' : null;
  }

  /**
   * Whether the slot overlaps the artist's appointments, time blocks and Google Calendar events; with
   * `appointmentsOnly`, only the studio's appointments (a time staff chose themselves, G4).
   */
  async overlapsExisting(
    staffId: string,
    date: string,
    timeSlot: string,
    durationHours: number,
    { appointmentsOnly = false }: { appointmentsOnly?: boolean } = {},
  ): Promise<boolean> {
    const { start, end } = slotToRange(date, timeSlot, durationHours);
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(start);
    dayEnd.setHours(23, 59, 59, 999);
    const candidates = await this.dayAppointments(staffId, dayStart, dayEnd, !appointmentsOnly);

    const overlapsDb = candidates.some((item) => {
      const itemEnd = new Date(
        item.startTime.getTime() + (item.durationMinutes || 120) * 60_000,
      );
      return start < itemEnd && end > item.startTime;
    });
    if (overlapsDb || appointmentsOnly) return overlapsDb;

    // Personal events in the artist's Google Calendar also block the slot.
    const known = new Set(
      candidates.flatMap((c) => (c.googleEventId ? [c.googleEventId] : [])),
    );
    const busy = await this.google
      .busyIntervals(staffId, date, known)
      .catch(() => []);
    const reqStart = timeStringToMinutes(timeSlot);
    const reqEnd = reqStart + Math.round(durationHours * 60);
    return busy.some((b) => reqStart < b.end && reqEnd > b.start);
  }

  async checkAvailability(input: {
    staffId: string;
    date: string;
    timeSlot: string;
    durationHours: number;
    allowException?: boolean;
  }): Promise<AvailabilityCheckResult> {
    const {
      staffId,
      date,
      timeSlot,
      durationHours,
      allowException = false,
    } = input;
    if (slotIsInPast(date, timeSlot, Date.now()))
      return { available: false, reason: 'date_in_past' };
    if ((await this.closures.isClosedOn(date)).closed)
      return { available: false, reason: 'studio_closed' };
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
    });
    if (!staff) return { available: false, reason: 'invalid_staff_id' };

    // Staff explicitly approved an exception in the chat: bypass the schedule restrictions.
    if (allowException) {
      return {
        available: true,
        isException: true,
        reason: 'available',
        suggestedPhrasing: 'המשבצת אושרה כחריגה על פי הנחיית הצוות בשיחה.',
      };
    }

    const windows = parseWorkHours(staff.workHours);
    if (windows.length === 0)
      return { available: false, reason: 'no_working_hours_configured' };

    const [year = 2026, month = 1, day = 1] = date.split('-').map(Number);
    const dayOfWeek = new Date(year, month - 1, day).getDay();
    const dayWindows: TimeInterval[] = windows
      .filter((w) => w.dayOfWeek === dayOfWeek)
      .map((w) => ({
        start: timeStringToMinutes(w.startTime),
        end: timeStringToMinutes(w.endTime),
      }));

    if (dayWindows.length === 0) {
      const alternativeSlots = await this.alternativeSlots(
        staffId,
        date,
        durationHours,
      );
      return {
        available: false,
        reason: 'outside_working_hours',
        alternativeSlots,
      };
    }

    const { start } = slotToRange(date, timeSlot, durationHours);
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(start);
    dayEnd.setHours(23, 59, 59, 999);
    const appointments = await this.dayAppointments(staffId, dayStart, dayEnd);

    const busyIntervals: TimeInterval[] = appointments.map((appt) => {
      const startMins =
        appt.startTime.getHours() * 60 + appt.startTime.getMinutes();
      return {
        start: startMins,
        end: startMins + (appt.durationMinutes || 120),
      };
    });
    const known = new Set(
      appointments.flatMap((a) => (a.googleEventId ? [a.googleEventId] : [])),
    );
    busyIntervals.push(
      ...(await this.google
        .busyIntervals(staffId, date, known)
        .catch(() => [])),
    );

    const freeIntervals = calculateFreeIntervals(dayWindows, busyIntervals);
    const reqStartMins = timeStringToMinutes(timeSlot);
    const reqDurMins = Math.round(durationHours * 60);
    const availability = checkSlotAvailability(
      freeIntervals,
      reqStartMins,
      reqDurMins,
    );

    if (!availability.available) {
      const alternativeSlots = await this.alternativeSlots(
        staffId,
        date,
        durationHours,
      );
      const isWithinWorkHours = dayWindows.some(
        (w) => reqStartMins >= w.start && reqStartMins + reqDurMins <= w.end,
      );
      return {
        available: false,
        reason: isWithinWorkHours ? 'slot_taken' : 'outside_working_hours',
        alternativeSlots,
      };
    }
    return { available: true, reason: 'available' };
  }

  async artistSchedule(input: {
    staffId: string;
    fromDate: string;
    days: number;
  }): Promise<ScheduleEntry[]> {
    const startDate = fromYmd(input.fromDate);
    const endDate = addDays(startDate, input.days);
    endDate.setHours(23, 59, 59, 999);
    const [records, segments] = await Promise.all([
      this.dayAppointments(input.staffId, startDate, endDate, false),
      this.blockSegments(input.staffId, startDate, endDate),
    ]);
    return [...records.map(toScheduleEntry), ...segments.map(blockEntry)];
  }

  async availableSlots(input: {
    staffId: string;
    fromDate: string;
    days?: number;
    durationHours?: number;
    stepMinutes?: number;
  }): Promise<AvailableSlotsResult> {
    const {
      staffId,
      fromDate,
      days = 7,
      durationHours = 2,
      stepMinutes = 30,
    } = input;
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
    });
    const artistName = staff?.name || 'המקעקע';
    const windows = parseWorkHours(staff?.workHours);
    const formattedHours = windows.map((w) => ({
      day: DAYS_HEBREW[w.dayOfWeek] || String(w.dayOfWeek),
      startTime: w.startTime,
      endTime: w.endTime,
    }));

    if (!staff || windows.length === 0) {
      return {
        artistName,
        durationHours,
        availableDays: [],
        readyToUseProposal: !staff
          ? 'מזהה אמן לא תקין.'
          : 'לא הוגדרו שעות עבודה לאמן זה.',
        totalSlotsFound: 0,
        bookedAppointments: [],
        workingHours: formattedHours,
      };
    }

    const startDate = fromYmd(fromDate);
    const endDate = addDays(startDate, days);
    endDate.setHours(23, 59, 59, 999);
    const [records, segments] = await Promise.all([
      this.dayAppointments(staffId, startDate, endDate, false),
      this.blockSegments(staffId, startDate, endDate),
    ]);

    // One batch fetch of the artist's personal Google events for the whole range.
    const knownGoogleEventIds = new Set(
      records.flatMap((r) => (r.googleEventId ? [r.googleEventId] : [])),
    );
    const googleEvents = await this.google
      .events(staffId, startDate.toISOString(), endDate.toISOString())
      .catch(() => []);

    const bookedAppointments: ScheduleEntry[] = [
      ...records.map(toScheduleEntry),
      ...segments.map(blockEntry),
    ];

    const availableDays: AvailableDaySlots[] = [];
    const todayStr = toYmd(new Date());
    const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
    const durationMins = Math.round(durationHours * 60);

    for (let d = 0; d < days; d++) {
      const curDate = addDays(startDate, d);
      const dateStr = toYmd(curDate);
      const dayOfWeekIdx = curDate.getDay();
      const dayName = DAYS_HEBREW[dayOfWeekIdx] || 'לא ידוע';

      if (dateStr < todayStr) continue;

      const closure = await this.closures.isClosedOn(dateStr);
      if (closure.closed) continue;

      const dayWindows: TimeInterval[] = windows
        .filter((w) => w.dayOfWeek === dayOfWeekIdx)
        .map((w) => ({
          start: timeStringToMinutes(w.startTime),
          end: timeStringToMinutes(w.endTime),
        }));

      if (dayWindows.length === 0) continue;

      const busyIntervals: TimeInterval[] = records
        .filter((r) => toYmd(r.startTime) === dateStr)
        .map((r) => {
          const start = r.startTime;
          const dur = r.durationMinutes || 120;
          const startMins = start.getHours() * 60 + start.getMinutes();
          return { start: startMins, end: startMins + dur };
        });

      busyIntervals.push(
        ...segments
          .filter((seg) => seg.date === dateStr)
          .map((seg) => ({ start: seg.start, end: seg.end })),
      );

      // The artist's personal Google Calendar events of this day are busy time too.
      busyIntervals.push(
        ...this.google.filterForDay(googleEvents, dateStr, knownGoogleEventIds),
      );

      const daySlots = freeSlotsOfDay({
        dayWindows,
        busyIntervals,
        durationMins,
        stepMinutes,
        afterMinute: dateStr === todayStr ? nowMins + 30 : null,
      });

      if (daySlots.length === 0) continue;

      const isEntireDayFree = busyIntervals.length === 0;
      const workStartStr = minutesToTime(dayWindows[0]?.start ?? 600);
      const workEndStr = minutesToTime(
        dayWindows[dayWindows.length - 1]?.end ?? 1140,
      );
      const recommended = recommendedSlots(daySlots, durationMins);

      availableDays.push({
        date: dateStr,
        dayOfWeek: dayName,
        availableSlots: daySlots,
        recommendedSlots:
          recommended.length > 0 ? recommended : daySlots.slice(0, 3),
        summaryHebrew: daySummary({
          dayName,
          dateStr,
          isEntireDayFree,
          workStartStr,
          workEndStr,
          recommended,
          slotCount: daySlots.length,
        }),
        isEntireDayFree,
        workingHoursRange: `${workStartStr}-${workEndStr}`,
      });
    }

    return {
      artistName,
      durationHours,
      availableDays,
      readyToUseProposal: readyToUseProposal(
        availableDays,
        artistName,
        durationHours,
      ),
      totalSlotsFound: availableDays.reduce(
        (acc, d) => acc + d.availableSlots.length,
        0,
      ),
      bookedAppointments,
      workingHours: formattedHours,
    };
  }

  private async alternativeSlots(
    staffId: string,
    date: string,
    durationHours: number,
  ): Promise<string[]> {
    try {
      const res = await this.availableSlots({
        staffId,
        fromDate: date,
        days: 1,
        durationHours,
      });
      return res.availableDays[0]?.availableSlots || [];
    } catch {
      return [];
    }
  }
}
