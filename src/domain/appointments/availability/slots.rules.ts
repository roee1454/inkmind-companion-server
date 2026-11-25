import {
  addDays,
  minutesToTime,
  toYmd,
} from '../../../platform/common/time/date-utils.js';
import {
  calculateFreeIntervals,
  findFittingSlots,
  timeStringToMinutes,
  type TimeInterval,
} from '../../../platform/common/time/time-intervals.js';
import type {
  Appointment,
  TimeBlock,
} from '../../../generated/prisma/client.js';

export const DAYS_HEBREW = [
  'ראשון',
  'שני',
  'שלישי',
  'רביעי',
  'חמישי',
  'שישי',
  'שבת',
];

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

/** Local-time slot range (the studio zone is the process zone). */
export function slotToRange(
  date: string,
  timeSlot: string,
  durationHours: number,
) {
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
export function slotIsInPast(
  date: string,
  timeSlot: string,
  now: number,
): boolean {
  return slotToRange(date, timeSlot, 0).start.getTime() <= now;
}

/**
 * Up to three slots spread over the day's span, so the proposal covers morning, afternoon and
 * evening when the span allows instead of stepping through the morning (10:00, 11:00, 12:00).
 */
export function recommendedSlots(
  daySlots: string[],
  durationMins: number,
): string[] {
  const firstSlotMins = timeStringToMinutes(daySlots[0]!);
  const lastSlotMins = timeStringToMinutes(daySlots[daySlots.length - 1]!);
  const spanMins = lastSlotMins - firstSlotMins;
  const minSpacingMins =
    spanMins >= 180
      ? Math.max(durationMins, Math.floor(spanMins / 3))
      : Math.max(60, durationMins);

  const picked: string[] = [];
  for (const slot of daySlots) {
    const slotMins = timeStringToMinutes(slot);
    const tooClose = picked.some(
      (rec) => Math.abs(slotMins - timeStringToMinutes(rec)) < minSpacingMins,
    );
    if (!tooClose) picked.push(slot);
    if (picked.length >= 3) break;
  }

  if (picked.length < 3 && daySlots.length > picked.length) {
    for (const slot of daySlots) {
      if (!picked.includes(slot)) {
        picked.push(slot);
        if (picked.length >= 3) break;
      }
    }
    picked.sort();
  }
  return picked;
}

export function daySummary(input: {
  dayName: string;
  dateStr: string;
  isEntireDayFree: boolean;
  workStartStr: string;
  workEndStr: string;
  recommended: string[];
  slotCount: number;
}): string {
  const [, monthStr = '01', dayStr = '01'] = input.dateStr.split('-');
  const shortDate = `${dayStr}.${monthStr}`;
  return input.isEntireDayFree
    ? `${input.dayName} (${shortDate}): פנוי כל היום מ-${input.workStartStr} עד ${input.workEndStr}`
    : `${input.dayName} (${shortDate}): ${input.recommended.join(' או ')} (מתוך ${input.slotCount} משבצות פנויות)`;
}

/** The sentence the bot can read out as is. */
export function readyToUseProposal(
  availableDays: AvailableDaySlots[],
  artistName: string,
  durationHours: number,
): string {
  if (availableDays.length === 0)
    return `לא נמצאו תורים פנויים של ${durationHours} שעות בטווח התאריכים שנבדק.`;
  const daysProposal = availableDays.slice(0, 3).map((ad) => {
    const [, m = '01', d = '01'] = ad.date.split('-');
    if (ad.isEntireDayFree && ad.workingHoursRange) {
      const [start = '10:00', end = '18:00'] = ad.workingHoursRange.split('-');
      return `ב${ad.dayOfWeek} (${d}.${m}) פנוי כל היום מ-${start} עד ${end}`;
    }
    return `ב${ad.dayOfWeek} (${d}.${m}) ב-${ad.recommendedSlots.join(' או ב-')}`;
  });
  return `${artistName} פנוי: ${daysProposal.join(', ')}. איזו שעה נוחה לך?`;
}

export function blockEntry(seg: {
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

export function toScheduleEntry(
  item: Pick<Appointment, 'startTime' | 'durationMinutes' | 'status'>,
): ScheduleEntry {
  return {
    date: toYmd(item.startTime),
    timeSlot: minutesToTime(
      item.startTime.getHours() * 60 + item.startTime.getMinutes(),
    ),
    durationHours: (item.durationMinutes || 120) / 60,
    status: item.status || 'pending',
  };
}

/** Time blocks cut into one segment per day, for the range queries that work day by day. */
export function blockSegmentsOf(
  blocks: Pick<TimeBlock, 'startTime' | 'endTime'>[],
  from: Date,
  to: Date,
) {
  const segments: Array<{ date: string; start: number; end: number }> = [];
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
 * A block shaped like an appointment, clipped to the window (a block may span days), so every
 * availability rule treats it the same way: it is simply busy.
 */
export function blockAsAppointment(
  b: Pick<TimeBlock, 'id' | 'startTime' | 'endTime'>,
  staffId: string,
  from: Date,
  to: Date,
): Appointment {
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
}

/** The start times a session of `durationMins` fits at on one day; today's past hours (`afterMinute`) are dropped. */
export function freeSlotsOfDay(input: {
  dayWindows: TimeInterval[];
  busyIntervals: TimeInterval[];
  durationMins: number;
  stepMinutes: number;
  afterMinute: number | null;
}): string[] {
  const free = calculateFreeIntervals(input.dayWindows, input.busyIntervals);
  const slots = findFittingSlots(free, input.durationMins, input.stepMinutes);
  const { afterMinute } = input;
  return afterMinute === null
    ? slots
    : slots.filter((slot) => timeStringToMinutes(slot) > afterMinute);
}
