import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { Injectable } from '@nestjs/common';
import { AppointmentAvailabilityService } from '../../../domain/appointments/availability/availability.service.js';
import { bookingEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { ClosuresService } from '../../../domain/closures/closures.service.js';
import { parseWorkHours } from '../../../domain/staff/staff.rules.js';
import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { nearestAlternatives, overlaps, type SlotCheck, type SlotProblem, slotRuleProblem } from './slot.rules.js';

export type { SlotCheck, SlotProblem } from './slot.rules.js';

/** A block shorter than this many days from tomorrow is a busy slot, not time away. */
const AWAY_MIN_DAYS = 2;

/** Whether a slot can be booked: the booking rules, the artist's calendar, and the slots staff are deciding on. */
@Injectable()
export class SlotService {
  constructor(
    private readonly availability: AppointmentAvailabilityService,
    private readonly requests: BookingRequestsService,
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly waitlists: WaitlistService,
    private readonly closures: ClosuresService,
  ) {}

  /**
   * Why a day the customer named has nothing free (B-38, B-40): today or past, past the booking horizon (with
   * the last day that can be booked), the studio closed (with its reason), no artist working that weekday, or full.
   */
  async whyNoneOn(staffIds: string[], date: string, now: Date): Promise<DayProblem> {
    const { bookingHorizonDays } = await this.settings.get();
    const tomorrow = startOfTomorrow(now);
    const horizon = addDays(tomorrow, bookingHorizonDays);
    const lastDay = toYmd(addDays(horizon, -1));
    const day = fromYmd(date);
    if (day < tomorrow) return { reason: day < addDays(tomorrow, -1) ? 'past' : 'same_day', lastDay, note: null };
    if (day >= horizon) return { reason: 'beyond_horizon', lastDay, note: null };
    const closure = await this.closures.isClosedOn(date);
    if (closure.closed) return { reason: 'closed', lastDay, note: closure.reason };
    const staff = await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { workHours: true } });
    const works = staff.some((s) => parseWorkHours(s.workHours).some((w) => w.dayOfWeek === day.getDay()));
    return { reason: works ? 'full' : 'off_day', lastDay, note: null };
  }

  /**
   * R8: the artist is away when a time block covers all of tomorrow and runs on for days; returns the day
   * they are back, or null. A block of a few hours is only a busy slot.
   */
  async awayUntil(staffId: string, now = new Date()): Promise<Date | null> {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    const dayAfter = new Date(tomorrow);
    dayAfter.setDate(dayAfter.getDate() + AWAY_MIN_DAYS);
    const block = await this.prisma.timeBlock.findFirst({
      where: { staffId, startTime: { lte: tomorrow }, endTime: { gte: dayAfter } },
      orderBy: { endTime: 'desc' },
      select: { endTime: true },
    });
    return block?.endTime ?? null;
  }

  async check(input: SlotInput & { staffId: string }): Promise<SlotCheck> {
    const now = input.now ?? new Date();
    if (input.staffChosen) return this.checkStaffChosen(input, now);
    const { bookingHorizonDays } = await this.settings.get();
    const rule = slotRuleProblem(input.start, now, bookingHorizonDays);
    if (rule === 'beyond_horizon') {
      // B-40: the last week that can be booked is offered, with its last day.
      const last = addDays(startOfTomorrow(now), bookingHorizonDays - 1);
      const alternatives = await this.alternatives({ ...input, start: addDays(last, -6) }, now);
      return { check: 'invalid', problem: rule, alternatives, lastDay: `${last.getDate()}.${last.getMonth() + 1}.${last.getFullYear()}` };
    }
    if (rule) return { check: 'invalid', problem: rule, alternatives: rule === 'same_day' ? await this.alternatives(input, now) : [] };

    const date = toYmd(input.start);
    const timeSlot = `${String(input.start.getHours()).padStart(2, '0')}:${String(input.start.getMinutes()).padStart(2, '0')}`;
    const r = await this.availability.checkAvailability({ staffId: input.staffId, date, timeSlot, durationHours: input.durationMinutes / 60 });
    if (!r.available) {
      const problem: SlotProblem =
        r.reason === 'slot_taken' ? 'taken' : r.reason === 'studio_closed' ? 'closed' : r.reason === 'invalid_staff_id' ? 'artist_unknown' : r.reason === 'date_in_past' ? 'past' : 'outside_hours';
      return { check: problem === 'taken' ? 'taken' : 'invalid', problem, alternatives: await this.alternatives(input, now) };
    }
    if (await this.softHeld(input, input.start, now)) return { check: 'taken', problem: 'taken', alternatives: await this.alternatives(input, now) };
    return { check: 'ok', problem: null, alternatives: [] };
  }

  /**
   * R10: a consultation with any artist. The slot goes to the first artist free at that time; when none is,
   * the alternatives of all artists together, nearest first.
   */
  async checkAmong(staffIds: string[], input: SlotInput): Promise<SlotCheck & { staffId: string | null }> {
    const checks: SlotCheck[] = [];
    for (const staffId of staffIds) {
      const c = await this.check({ ...input, staffId });
      if (c.check === 'ok') return { ...c, staffId };
      checks.push(c);
    }
    const first = checks[0] ?? { check: 'invalid' as const, problem: 'artist_unknown' as const, alternatives: [] };
    const all = uniqueSorted(checks.flatMap((c) => c.alternatives));
    return { ...first, ...(checks.some((c) => c.check === 'taken') ? { check: 'taken' as const, problem: 'taken' as const } : {}), alternatives: nearestAlternatives(input.start, all), staffId: null };
  }

  /**
   * G4: a time staff offered themselves stands when the customer says yes. They chose it knowing the artist's
   * hours, time off and calendar, so only a studio appointment or another customer's hold booked on it since
   * counts as taken (and a time already past).
   */
  private async checkStaffChosen(input: SlotInput & { staffId: string }, now: Date): Promise<SlotCheck> {
    if (input.start <= now) return { check: 'invalid', problem: 'past', alternatives: [] };
    const time = `${String(input.start.getHours()).padStart(2, '0')}:${String(input.start.getMinutes()).padStart(2, '0')}`;
    const booked = await this.availability.overlapsExisting(input.staffId, toYmd(input.start), time, input.durationMinutes / 60, { appointmentsOnly: true });
    if (booked || (await this.softHeld(input, input.start, now))) return { check: 'taken', problem: 'taken', alternatives: await this.alternatives(input, now) };
    return { check: 'ok', problem: null, alternatives: [] };
  }

  /** The free starts of the named days for any of these artists, each start once. */
  async freeOnDaysAmong(staffIds: string[], input: { dates: string[]; durationMinutes: number; requestId?: string; customerId?: string; now?: Date }): Promise<Date[]> {
    const all: Date[] = [];
    for (const staffId of staffIds) all.push(...(await this.freeOnDays({ ...input, staffId })));
    return uniqueSorted(all);
  }

  /** Free starts for a week from the asked day (or from tomorrow), without the soft-held ones, the closest three. */
  async alternatives(input: { staffId: string; start: Date; durationMinutes: number; requestId?: string; customerId?: string }, now: Date): Promise<Date[]> {
    const tomorrow = startOfTomorrow(now);
    const from = input.start < tomorrow ? tomorrow : input.start;
    return nearestAlternatives(input.start, await this.freeStarts(input, from, 7, now));
  }

  /** The free starts of the days a customer named ("ראשון", "ראשון או שני"), from tomorrow on, in order. */
  async freeOnDays(input: { staffId: string; dates: string[]; durationMinutes: number; requestId?: string; customerId?: string; now?: Date }): Promise<Date[]> {
    const now = input.now ?? new Date();
    const out: Date[] = [];
    for (const date of input.dates) out.push(...(await this.freeStarts(input, fromYmd(date), 1, now)));
    return out;
  }

  private async freeStarts(input: { staffId: string; durationMinutes: number; requestId?: string; customerId?: string }, from: Date, days: number, now: Date): Promise<Date[]> {
    const tomorrow = startOfTomorrow(now);
    // Nothing past the booking horizon is offered (B-40).
    const horizon = addDays(tomorrow, (await this.settings.get()).bookingHorizonDays);
    const { availableDays } = await this.availability.availableSlots({
      staffId: input.staffId,
      fromDate: toYmd(from),
      days,
      durationHours: input.durationMinutes / 60,
    });
    const free = availableDays.flatMap((d) =>
      d.availableSlots.map((hm) => {
        const [y, m, day] = d.date.split('-').map(Number);
        const [hh, mm] = hm.split(':').map(Number);
        return new Date(y, m - 1, day, hh, mm);
      }),
    );
    const open: Date[] = [];
    for (const s of free) if (s >= tomorrow && s < horizon && !(await this.softHeld(input, s, now))) open.push(s);
    return open;
  }

  private async softHeld(input: { staffId: string; durationMinutes: number; requestId?: string; customerId?: string }, start: Date, now: Date): Promise<boolean> {
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const holds = await this.requests.softHolds(input.staffId, dayStart, dayEnd, input.requestId, now);
    const held = holds.some((h) => {
      const minutes = h.estimate === null ? 120 : bookingEstimateSchema.parse(h.estimate).durationMinutes;
      return h.proposedStart !== null && overlaps(start, input.durationMinutes, h.proposedStart, minutes);
    });
    if (held) return true;
    // A slot offered to someone on the waitlist is theirs until they answer or the offer lapses (W3).
    const offers = await this.waitlists.offeredBlocks(input.staffId, dayStart, dayEnd);
    return offers.some((o) => o.customerId !== input.customerId && overlaps(start, input.durationMinutes, o.start, o.durationMinutes ?? 120));
  }
}

interface SlotInput {
  start: Date;
  durationMinutes: number;
  requestId?: string;
  customerId?: string;
  now?: Date;
  /** Staff offered this time themselves (card `propose_slot`): their choice, not the bot's rules (G4). */
  staffChosen?: boolean;
}

export interface DayProblem {
  reason: 'past' | 'same_day' | 'beyond_horizon' | 'closed' | 'off_day' | 'full';
  /** The last day that can be booked, YYYY-MM-DD. */
  lastDay: string;
  /** The closure's reason ("ערב חג"), when the studio is closed. */
  note: string | null;
}

function uniqueSorted(dates: Date[]): Date[] {
  return [...new Set(dates.map((d) => d.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
}

function startOfTomorrow(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d;
}
