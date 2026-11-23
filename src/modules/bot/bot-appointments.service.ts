import { Injectable } from '@nestjs/common';
import { messageMediaPath } from '../../domain/conversations/messages.service.js';
import { bookingLock } from '../../platform/common/concurrency/keyed-lock.js';
import {
  addDays,
  fromYmd,
  minutesToTime,
  toYmd,
} from '../../platform/common/time/date-utils.js';
import {
  calculateFreeIntervals,
  checkSlotAvailability,
  findFittingSlots,
  timeStringToMinutes,
  type TimeInterval,
} from '../../platform/common/time/time-intervals.js';
import { parseWorkHours } from '../../domain/staff/staff.rules.js';
import type { Appointment } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { WaitlistService } from '../../domain/waitlist/waitlist.service.js';
import {
  attribution,
  type StatusActor,
} from '../../platform/history/attribution.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { GoogleSyncService } from '../google-calendar/google-sync.service.js';
import { FreedSlotRelay } from '../scheduling/freed-slot.relay.js';
import { ClosuresService } from '../../domain/closures/closures.service.js';
import { GoogleBusyPort } from './google-busy.port.js';
import { InquiryProjectService } from '../../domain/projects/inquiry-project.service.js';
import type { CancelledBy } from '../../generated/prisma/enums.js';

/** A booking that is pending or confirmed. */
const ACTIVE = ['pending', 'confirmed'] as const;

/** Local-time slot range (the old code's process-zone rule: the studio zone is the process zone). */
function slotToRange(date: string, timeSlot: string, durationHours: number) {
  const [year = 2026, month = 1, day = 1] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = timeSlot.split(':').map(Number);
  const start = new Date(year, month - 1, day, hour, minute);
  const end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  return { start, end };
}

/**
 * Past-date gate: the model resolves relative dates ("ראשון הבא") itself, and a miss-by-a-week lands on
 * a date that already passed. Without this gate that slot reads as available and gets booked silently.
 */
function slotIsInPast(date: string, timeSlot: string): boolean {
  return slotToRange(date, timeSlot, 0).start.getTime() <= Date.now();
}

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

export interface ScheduleEntry {
  date: string;
  timeSlot: string;
  durationHours: number;
  status: string;
}

export interface AvailableDaySlots {
  date: string;
  dayOfWeek: string;
  availableSlots: string[];
  recommendedSlots: string[];
  summaryHebrew: string;
  isEntireDayFree?: boolean;
  workingHoursRange?: string;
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

export interface CreatePendingHoldInput {
  customerId: string;
  staffId: string;
  date: string;
  timeSlot: string;
  durationHours: number;
  tattooDescription: string;
  type?: 'tattoo' | 'sketch';
  /** Only for a touch-up; otherwise the kind follows the type. */
  kind?: 'touch_up';
  allowException?: boolean;
}

export interface CreatePendingHoldResult {
  status:
    | 'created'
    | 'already_pending'
    | 'slot_taken'
    | 'invalid_staff_id'
    | 'date_in_past'
    | 'studio_closed';
  appointmentId: string | null;
}

export interface PastCustomerAppointmentsInfo {
  isReturning: boolean;
  totalPastAppointments: number;
  lastAppointmentDate: string | null;
  lastStaffName: string | null;
  lastTattooDescription: string | null;
}

const DAYS_HEBREW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/**
 * Appointment operations of the WhatsApp bot. A bot turn has no staff session, so it cannot use the
 * staff endpoints; these are the bot-safe equivalents, scoped to what the tool-calling engine needs:
 * read availability, read the schedule, hold a slot, cancel. Ported from `bot-appointments.server.ts`.
 */
@Injectable()
export class BotAppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly closures: ClosuresService,
    private readonly writer: AppointmentWriter,
    private readonly google: GoogleBusyPort,
    private readonly active: ActiveAppointmentService,
    private readonly inquiry: InquiryProjectService,
    private readonly freedSlots: FreedSlotRelay,
    private readonly googleSync: GoogleSyncService,
    private readonly waitlist: WaitlistService,
  ) {}

  private async staffExists(staffId: string): Promise<boolean> {
    return (await this.prisma.staff.count({ where: { id: staffId } })) > 0;
  }

  private blocksIn(staffId: string, from: Date, to: Date) {
    return this.prisma.timeBlock.findMany({
      where: { staffId, startTime: { lte: to }, endTime: { gt: from } },
    });
  }

  /** Time blocks cut into one segment per day, for the range queries that work day by day. */
  private async blockSegments(staffId: string, from: Date, to: Date) {
    const segments: Array<{ date: string; start: number; end: number }> = [];
    for (const b of await this.blocksIn(staffId, from, to)) {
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
        const dayEnd = dayStart + 24 * 60 * 60_000;
        const start = Math.max(first.getTime(), dayStart);
        const end = Math.min(last.getTime(), dayEnd);
        if (end <= start) continue;
        segments.push({
          date: toYmd(day),
          start: Math.round((start - dayStart) / 60_000),
          end: Math.round((end - dayStart) / 60_000),
        });
      }
    }
    return segments;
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
    const asAppointments = blocks.map((b) => {
      const start = b.startTime > from ? b.startTime : from;
      const end = b.endTime < to ? b.endTime : to;
      return {
        id: `block:${b.id}`,
        staffId,
        status: 'confirmed',
        startTime: start,
        durationMinutes: Math.max(
          1,
          Math.round((end.getTime() - start.getTime()) / 60_000),
        ),
        googleEventId: null,
      } as unknown as Appointment;
    });
    return [...appointments, ...asAppointments].sort(
      (a, b) => a.startTime.getTime() - b.startTime.getTime(),
    );
  }

  private async overlapsExisting(
    staffId: string,
    date: string,
    timeSlot: string,
    durationHours: number,
  ): Promise<boolean> {
    const { start, end } = slotToRange(date, timeSlot, durationHours);
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(start);
    dayEnd.setHours(23, 59, 59, 999);
    const candidates = await this.dayAppointments(staffId, dayStart, dayEnd);

    const overlapsDb = candidates.some((item) => {
      const itemEnd = new Date(
        item.startTime.getTime() + (item.durationMinutes || 120) * 60_000,
      );
      return start < itemEnd && end > item.startTime;
    });
    if (overlapsDb) return true;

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
    if (slotIsInPast(date, timeSlot))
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

      // Bug 24: Merge personal Google Calendar events for this day
      const googleBusy = this.google.filterForDay(
        googleEvents,
        dateStr,
        knownGoogleEventIds,
      );
      busyIntervals.push(...googleBusy);

      const freeIntervals = calculateFreeIntervals(dayWindows, busyIntervals);
      let daySlots = findFittingSlots(freeIntervals, durationMins, stepMinutes);

      // Filter out past hours if checking today
      if (dateStr === todayStr) {
        daySlots = daySlots.filter(
          (slot) => timeStringToMinutes(slot) > nowMins + 30,
        );
      }

      if (daySlots.length === 0) continue;

      const isEntireDayFree = busyIntervals.length === 0;
      const workStartStr = minutesToTime(dayWindows[0]?.start ?? 600);
      const workEndStr = minutesToTime(
        dayWindows[dayWindows.length - 1]?.end ?? 1140,
      );
      const workingHoursRange = `${workStartStr}-${workEndStr}`;

      // Calculate span of available slots
      const firstSlotMins = timeStringToMinutes(daySlots[0]!);
      const lastSlotMins = timeStringToMinutes(daySlots[daySlots.length - 1]!);
      const spanMins = lastSlotMins - firstSlotMins;

      // Recommended slots: pick up to 3 well-distributed slots across the available span
      // Instead of always stepping by 60 mins and stopping in the morning (10:00, 11:00, 12:00),
      // we adapt spacing to cover morning, afternoon and evening when the span allows.
      const minSpacingMins =
        spanMins >= 180
          ? Math.max(durationMins, Math.floor(spanMins / 3))
          : Math.max(60, durationMins);

      const recommendedSlots: string[] = [];

      for (const slot of daySlots) {
        const slotMins = timeStringToMinutes(slot);
        const tooClose = recommendedSlots.some((rec) => {
          return Math.abs(slotMins - timeStringToMinutes(rec)) < minSpacingMins;
        });
        if (!tooClose) {
          recommendedSlots.push(slot);
        }
        if (recommendedSlots.length >= 3) break;
      }

      if (
        recommendedSlots.length < 3 &&
        daySlots.length > recommendedSlots.length
      ) {
        for (const slot of daySlots) {
          if (!recommendedSlots.includes(slot)) {
            recommendedSlots.push(slot);
            if (recommendedSlots.length >= 3) break;
          }
        }
        recommendedSlots.sort();
      }

      const [, monthStr = '01', dayStr = '01'] = dateStr.split('-');
      const shortDate = `${dayStr}.${monthStr}`;
      const summaryHebrew = isEntireDayFree
        ? `${dayName} (${shortDate}): פנוי כל היום מ-${workStartStr} עד ${workEndStr}`
        : `${dayName} (${shortDate}): ${recommendedSlots.join(' או ')} (מתוך ${daySlots.length} משבצות פנויות)`;

      availableDays.push({
        date: dateStr,
        dayOfWeek: dayName,
        availableSlots: daySlots,
        recommendedSlots:
          recommendedSlots.length > 0 ? recommendedSlots : daySlots.slice(0, 3),
        summaryHebrew,
        isEntireDayFree,
        workingHoursRange,
      });
    }

    const totalSlotsFound = availableDays.reduce(
      (acc, d) => acc + d.availableSlots.length,
      0,
    );

    let readyToUseProposal = '';
    if (availableDays.length === 0) {
      readyToUseProposal = `לא נמצאו תורים פנויים של ${durationHours} שעות בטווח התאריכים שנבדק.`;
    } else {
      const daysProposal = availableDays.slice(0, 3).map((ad) => {
        const [, m = '01', d = '01'] = ad.date.split('-');
        if (ad.isEntireDayFree && ad.workingHoursRange) {
          const [start = '10:00', end = '18:00'] =
            ad.workingHoursRange.split('-');
          return `ב${ad.dayOfWeek} (${d}.${m}) פנוי כל היום מ-${start} עד ${end}`;
        }
        return `ב${ad.dayOfWeek} (${d}.${m}) ב-${ad.recommendedSlots.join(' או ב-')}`;
      });
      readyToUseProposal = `${artistName} פנוי: ${daysProposal.join(', ')}. איזו שעה נוחה לך?`;
    }

    return {
      artistName,
      durationHours,
      availableDays,
      readyToUseProposal,
      totalSlotsFound,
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

  /**
   * Creates an idempotent pending hold: re-validates the slot on the server (never trusts the model's own
   * earlier `check_availability`) and replaces any pending hold of the same customer so holds do not leak
   * (Bug 9). Serialized per staff member so two bookings cannot both pass the overlap check.
   */
  async createPendingHold(
    input: CreatePendingHoldInput,
  ): Promise<CreatePendingHoldResult> {
    const {
      customerId,
      staffId,
      date,
      timeSlot,
      durationHours,
      tattooDescription,
      type = 'tattoo',
      kind,
      allowException = false,
    } = input;
    if (slotIsInPast(date, timeSlot))
      return { status: 'date_in_past', appointmentId: null };
    if ((await this.closures.isClosedOn(date)).closed)
      return { status: 'studio_closed', appointmentId: null };
    if (!(await this.staffExists(staffId)))
      return { status: 'invalid_staff_id', appointmentId: null };
    const { start } = slotToRange(date, timeSlot, durationHours);

    return bookingLock.runExclusive(staffId, async () => {
      // 1. An identical hold is already pending.
      const exact = await this.prisma.appointment.findFirst({
        where: { customerId, staffId, status: 'pending', startTime: start },
      });
      if (exact)
        return { status: 'already_pending' as const, appointmentId: exact.id };

      // 2. Overlap, unless staff explicitly granted an exception.
      if (
        !allowException &&
        (await this.overlapsExisting(staffId, date, timeSlot, durationHours))
      )
        return { status: 'slot_taken' as const, appointmentId: null };

      // 3. Any previous pending hold of this customer is replaced.
      const previousPending = await this.prisma.appointment.findMany({
        where: { customerId, status: 'pending' },
      });
      for (const old of previousPending) {
        await this.cancel(old, {
          actor: 'bot',
          reason: 'hold_replaced',
          cancelledBy: 'system',
        }).catch(() => null);
      }

      // 3.5 Inspiration images sent during THIS booking session.
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId },
      });
      let inspirationImages: string[] = [];
      let inspirationMessageIds: string[] = [];
      if (conversation) {
        let sessionStart = conversation.bookingSessionStartedAt;
        if (!sessionStart) {
          const lastClosed = await this.prisma.appointment.findFirst({
            where: { customerId, status: { in: ['completed', 'cancelled'] } },
            orderBy: { updatedAt: 'desc' },
          });
          sessionStart = lastClosed?.updatedAt ?? null;
        }
        const messages = await this.prisma.message.findMany({
          where: {
            conversationId: conversation.id,
            direction: 'inbound',
            mediaKey: { not: null },
            OR: [{ mediaCategory: 'inspiration' }, { mediaCategory: null }],
            ...(sessionStart ? { timestamp: { gte: sessionStart } } : {}),
          },
          orderBy: { timestamp: 'asc' },
        });
        inspirationImages = messages.map((m) => messageMediaPath(m.id));
        inspirationMessageIds = messages.map((m) => m.id);
      }

      // 4. The new hold joins the project the bot is already booking for, or the one of the hold it just
      // replaced; otherwise the writer starts a new project.
      const projectId =
        conversation?.activeProjectId || previousPending[0]?.projectId || null;
      const created = await this.prisma.$transaction((tx) =>
        this.writer.create(
          tx,
          {
            projectId,
            customerId,
            staffId,
            startTime: start,
            durationMinutes: Math.round(durationHours * 60),
            type,
            ...(kind ? { kind } : {}),
            tattooDescription,
            source: 'ai_bot',
            isException: allowException,
            referenceImages: inspirationImages,
          },
          attribution('bot', 'bot_hold'),
        ),
      );

      if (conversation && conversation.activeProjectId !== created.projectId) {
        await this.prisma.conversation
          .update({
            where: { id: conversation.id },
            data: { activeProjectId: created.projectId },
          })
          .catch(() => null);
      }
      if (created.projectId) {
        await this.inquiry
          .title(created.projectId, tattooDescription)
          .catch(() => null);
      }
      if (inspirationMessageIds.length > 0) {
        await this.prisma.message
          .updateMany({
            where: { id: { in: inspirationMessageIds }, appointmentId: null },
            data: { appointmentId: created.id },
          })
          .catch(() => null);
      }
      return { status: 'created' as const, appointmentId: created.id };
    });
  }

  /** All of the customer's active upcoming appointments (pending or confirmed). */
  async activeAppointments(customerId: string, now: Date = new Date()) {
    const threshold = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const rows = await this.prisma.appointment.findMany({
      where: {
        customerId,
        status: { in: [...ACTIVE] },
        startTime: { gte: threshold },
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
    return this.active.withDeposit(rows);
  }

  activeAppointment(customerId: string, appointmentId?: string) {
    return this.active.forBot(customerId, appointmentId);
  }

  async pastCustomerInfo(
    customerId: string,
  ): Promise<PastCustomerAppointmentsInfo> {
    const past = await this.prisma.appointment
      .findMany({
        where: {
          customerId,
          OR: [
            { status: 'completed' },
            { status: 'confirmed', startTime: { lt: new Date() } },
          ],
        },
        orderBy: { startTime: 'desc' },
        take: 10,
        include: { staff: true },
      })
      .catch(() => []);
    const latest = past[0];
    if (!latest) {
      return {
        isReturning: false,
        totalPastAppointments: 0,
        lastAppointmentDate: null,
        lastStaffName: null,
        lastTattooDescription: null,
      };
    }
    return {
      isReturning: true,
      totalPastAppointments: past.length,
      lastAppointmentDate: toYmd(latest.startTime),
      lastStaffName: latest.staff?.name || null,
      lastTattooDescription: latest.tattooDescription || null,
    };
  }

  /** Cancels an appointment on the customer's behalf (or the system's) and releases what waited on it. */
  async cancel(
    appointment: Pick<Appointment, 'id'>,
    by: { actor: StatusActor; reason: string; cancelledBy?: CancelledBy } = {
      actor: 'customer',
      reason: 'customer_request',
    },
  ): Promise<void> {
    const before = await this.prisma.appointment.findUnique({
      where: { id: appointment.id },
    });
    await this.prisma.$transaction(async (tx) => {
      await this.writer.update(
        tx,
        appointment.id,
        { status: 'cancelled' },
        attribution(by.actor, by.reason),
        { cancelledBy: by.cancelledBy },
      );
      await this.waitlist.releaseFor(tx, appointment.id);
    });
    if (before && before.status !== 'cancelled') {
      await this.googleSync.push(before.id);
      await this.freedSlots.freed({
        id: before.id,
        staffId: before.staffId,
        startTime: before.startTime,
        durationMinutes: before.durationMinutes || 120,
      });
    }
  }
}

function blockEntry(seg: {
  date: string;
  start: number;
  end: number;
}): ScheduleEntry {
  return {
    date: seg.date,
    timeSlot: minutesToTime(seg.start),
    durationHours: (seg.end - seg.start) / 60,
    status: 'blocked',
  };
}

function toScheduleEntry(item: Appointment): ScheduleEntry {
  return {
    date: toYmd(item.startTime),
    timeSlot: minutesToTime(
      item.startTime.getHours() * 60 + item.startTime.getMinutes(),
    ),
    durationHours: (item.durationMinutes || 120) / 60,
    status: item.status || 'pending',
  };
}
