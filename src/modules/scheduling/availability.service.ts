import { Injectable } from '@nestjs/common';
import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import {
  addDays,
  fromYmd,
  minutesOfDay,
  minutesToTime,
  timeToMinutes,
  toYmd,
  weekdayName,
} from '../../common/time/date-utils.js';
import {
  calculateFreeIntervals,
  checkSlotAvailability,
  findFittingSlots,
  type TimeInterval,
} from '../../common/time/time-intervals.js';
import type { TimeBlock } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ClosuresService } from '../closures/closures.service.js';
import { parseWorkHours } from '../staff/staff.rules.js';
import {
  daySummary,
  readyProposal,
  recommendSlots,
  slotIsInPast,
  slotToRange,
} from './availability.rules.js';
import type {
  AvailabilityCheckResult,
  AvailableDaySlots,
  AvailableSlotsResult,
  ScheduleEntry,
  SlotRejection,
} from './availability.types.js';
import { GoogleBusyPort } from './google-busy.port.js';

/** One stretch of an artist's day that is taken: an appointment or a time block, as minutes from midnight. */
interface BusySegment {
  date: string;
  start: number;
  end: number;
  status: string;
  googleEventId: string | null;
}

const toEntry = (s: BusySegment): ScheduleEntry => ({
  date: s.date,
  timeSlot: minutesToTime(s.start),
  durationHours: (s.end - s.start) / 60,
  status: s.status,
});

/** A time block cut into one segment per day it touches within the window. */
function blockSegments(blocks: TimeBlock[], from: Date, to: Date) {
  const segments: BusySegment[] = [];
  for (const b of blocks) {
    const first = b.startTime > from ? b.startTime : from;
    const last = b.endTime < to ? b.endTime : to;
    for (
      let day = new Date(
        first.getFullYear(),
        first.getMonth(),
        first.getDate(),
      );
      day <= last;
      day = addDays(day, 1)
    ) {
      const dayStart = day.getTime();
      const start = Math.max(first.getTime(), dayStart);
      const end = Math.min(last.getTime(), dayStart + 24 * 60 * 60_000);
      if (end <= start) continue;
      segments.push({
        date: toYmd(day),
        start: Math.round((start - dayStart) / 60_000),
        end: Math.round((end - dayStart) / 60_000),
        status: 'blocked',
        googleEventId: null,
      });
    }
  }
  return segments;
}

const endOfDay = (date: Date): Date => {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end;
};

/**
 * When an artist can be booked: their hours, the studio's closures, their appointments, their time
 * blocks and their personal Google calendar. Appointments and time blocks are read as one kind of
 * busy segment, so every rule below treats a block the way it treats an appointment.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly closures: ClosuresService,
    private readonly google: GoogleBusyPort,
  ) {}

  private async busySegments(
    staffId: string,
    from: Date,
    to: Date,
  ): Promise<BusySegment[]> {
    const [appointments, blocks] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          staffId,
          status: { in: ACTIVE_APPOINTMENT_STATUSES },
          startTime: { gte: from, lte: to },
        },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.timeBlock.findMany({
        where: { staffId, startTime: { lte: to }, endTime: { gt: from } },
      }),
    ]);
    return [
      ...appointments.map((a) => {
        const start = minutesOfDay(a.startTime);
        return {
          date: toYmd(a.startTime),
          start,
          end: start + a.durationMinutes,
          status: a.status,
          googleEventId: a.googleEventId,
        };
      }),
      ...blockSegments(blocks, from, to),
    ];
  }

  /** What makes a slot unbookable whatever the artist's hours are, or null. */
  async rejectionOf(
    staffId: string,
    date: string,
    timeSlot: string,
  ): Promise<SlotRejection | null> {
    if (slotIsInPast(date, timeSlot)) return 'date_in_past';
    if ((await this.closures.isClosedOn(date)).closed) return 'studio_closed';
    const staff = await this.prisma.staff.count({ where: { id: staffId } });
    return staff === 0 ? 'invalid_staff_id' : null;
  }

  /** Whether the slot overlaps an appointment, a time block or an event in the artist's personal calendar. */
  async isSlotTaken(
    staffId: string,
    date: string,
    timeSlot: string,
    durationHours: number,
  ): Promise<boolean> {
    const { start } = slotToRange(date, timeSlot, durationHours);
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const segments = await this.busySegments(
      staffId,
      dayStart,
      endOfDay(start),
    );
    const reqStart = timeToMinutes(timeSlot);
    const reqEnd = reqStart + Math.round(durationHours * 60);
    if (segments.some((s) => reqStart < s.end && reqEnd > s.start)) return true;

    const known = new Set(segments.flatMap((s) => s.googleEventId ?? []));
    const busy = await this.google
      .busyIntervals(staffId, date, known)
      .catch(() => []);
    return busy.some((b) => reqStart < b.end && reqEnd > b.start);
  }

  async checkAvailability(input: {
    staffId: string;
    date: string;
    timeSlot: string;
    durationHours: number;
    allowException?: boolean;
  }): Promise<AvailabilityCheckResult> {
    const { staffId, date, timeSlot, durationHours } = input;
    const rejection = await this.rejectionOf(staffId, date, timeSlot);
    if (rejection) return { available: false, reason: rejection };

    // Staff explicitly approved an exception in the chat: bypass the schedule restrictions.
    if (input.allowException) {
      return {
        available: true,
        isException: true,
        reason: 'available',
        suggestedPhrasing: 'המשבצת אושרה כחריגה על פי הנחיית הצוות בשיחה.',
      };
    }

    const staff = await this.prisma.staff.findUniqueOrThrow({
      where: { id: staffId },
    });
    const windows = parseWorkHours(staff.workHours);
    if (windows.length === 0)
      return { available: false, reason: 'no_working_hours_configured' };

    const dayOfWeek = fromYmd(date).getDay();
    const dayWindows: TimeInterval[] = windows
      .filter((w) => w.dayOfWeek === dayOfWeek)
      .map((w) => ({
        start: timeToMinutes(w.startTime),
        end: timeToMinutes(w.endTime),
      }));

    if (dayWindows.length === 0) {
      return {
        available: false,
        reason: 'outside_working_hours',
        alternativeSlots: await this.alternativeSlots(
          staffId,
          date,
          durationHours,
        ),
      };
    }

    const { start } = slotToRange(date, timeSlot, durationHours);
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const segments = await this.busySegments(
      staffId,
      dayStart,
      endOfDay(start),
    );
    const busyIntervals: TimeInterval[] = segments.map((s) => ({
      start: s.start,
      end: s.end,
    }));
    const known = new Set(segments.flatMap((s) => s.googleEventId ?? []));
    busyIntervals.push(
      ...(await this.google
        .busyIntervals(staffId, date, known)
        .catch(() => [])),
    );

    const freeIntervals = calculateFreeIntervals(dayWindows, busyIntervals);
    const reqStartMins = timeToMinutes(timeSlot);
    const reqDurMins = Math.round(durationHours * 60);
    const availability = checkSlotAvailability(
      freeIntervals,
      reqStartMins,
      reqDurMins,
    );
    if (availability.available) return { available: true, reason: 'available' };

    const isWithinWorkHours = dayWindows.some(
      (w) => reqStartMins >= w.start && reqStartMins + reqDurMins <= w.end,
    );
    return {
      available: false,
      reason: isWithinWorkHours ? 'slot_taken' : 'outside_working_hours',
      alternativeSlots: await this.alternativeSlots(
        staffId,
        date,
        durationHours,
      ),
    };
  }

  async artistSchedule(input: {
    staffId: string;
    fromDate: string;
    days: number;
  }): Promise<ScheduleEntry[]> {
    const startDate = fromYmd(input.fromDate);
    const segments = await this.busySegments(
      input.staffId,
      startDate,
      endOfDay(addDays(startDate, input.days)),
    );
    return segments.map(toEntry);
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
    const workingHours = windows.map((w) => ({
      day: weekdayName(w.dayOfWeek),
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
        workingHours,
      };
    }

    const startDate = fromYmd(fromDate);
    const endDate = endOfDay(addDays(startDate, days));
    const segments = await this.busySegments(staffId, startDate, endDate);
    // One batch fetch of the artist's personal Google events for the whole range.
    const known = new Set(segments.flatMap((s) => s.googleEventId ?? []));
    const googleEvents = await this.google
      .events(staffId, startDate.toISOString(), endDate.toISOString())
      .catch(() => []);

    const availableDays: AvailableDaySlots[] = [];
    const todayStr = toYmd(new Date());
    const nowMins = minutesOfDay(new Date());
    const durationMins = Math.round(durationHours * 60);

    for (let d = 0; d < days; d++) {
      const curDate = addDays(startDate, d);
      const dateStr = toYmd(curDate);
      if (dateStr < todayStr) continue;
      if ((await this.closures.isClosedOn(dateStr)).closed) continue;

      const dayWindows: TimeInterval[] = windows
        .filter((w) => w.dayOfWeek === curDate.getDay())
        .map((w) => ({
          start: timeToMinutes(w.startTime),
          end: timeToMinutes(w.endTime),
        }));
      if (dayWindows.length === 0) continue;

      const busyIntervals: TimeInterval[] = [
        ...segments
          .filter((s) => s.date === dateStr)
          .map((s) => ({ start: s.start, end: s.end })),
        ...this.google.filterForDay(googleEvents, dateStr, known),
      ];

      let daySlots = findFittingSlots(
        calculateFreeIntervals(dayWindows, busyIntervals),
        durationMins,
        stepMinutes,
      );
      if (dateStr === todayStr)
        daySlots = daySlots.filter(
          (slot) => timeToMinutes(slot) > nowMins + 30,
        );
      if (daySlots.length === 0) continue;

      const isEntireDayFree = busyIntervals.length === 0;
      const workWindow = {
        start: dayWindows[0]?.start ?? 600,
        end: dayWindows[dayWindows.length - 1]?.end ?? 1140,
      };
      const recommended = recommendSlots(daySlots, durationMins);
      const dayName = weekdayName(curDate.getDay());
      availableDays.push({
        date: dateStr,
        dayOfWeek: dayName,
        availableSlots: daySlots,
        recommendedSlots: recommended,
        summaryHebrew: daySummary({
          dayName,
          date: dateStr,
          isEntireDayFree,
          workWindow,
          recommended,
          freeCount: daySlots.length,
        }),
        isEntireDayFree,
        workingHoursRange: `${minutesToTime(workWindow.start)}-${minutesToTime(workWindow.end)}`,
      });
    }

    return {
      artistName,
      durationHours,
      availableDays,
      readyToUseProposal: readyProposal(
        artistName,
        durationHours,
        availableDays,
      ),
      totalSlotsFound: availableDays.reduce(
        (sum, day) => sum + day.availableSlots.length,
        0,
      ),
      bookedAppointments: segments.map(toEntry),
      workingHours,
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
