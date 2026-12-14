import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { Injectable } from '@nestjs/common';
import { AppointmentAvailabilityService } from '../../../domain/appointments/availability/availability.service.js';
import { bookingEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { nearestAlternatives, type SlotCheck, type SlotProblem, slotRuleProblem } from './slot.rules.js';

export type { SlotCheck, SlotProblem } from './slot.rules.js';

const overlaps = (a: Date, aMin: number, b: Date, bMin: number) =>
  a.getTime() < b.getTime() + bMin * 60_000 && b.getTime() < a.getTime() + aMin * 60_000;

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
  ) {}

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

  async check(input: { staffId: string; start: Date; durationMinutes: number; requestId?: string; customerId?: string; now?: Date }): Promise<SlotCheck> {
    const now = input.now ?? new Date();
    const { bookingHorizonDays } = await this.settings.get();
    const rule = slotRuleProblem(input.start, now, bookingHorizonDays);
    if (rule) return { check: 'invalid', problem: rule, alternatives: rule === 'same_day' ? await this.alternatives(input, now) : [] };

    const date = toYmd(input.start);
    const timeSlot = `${String(input.start.getHours()).padStart(2, '0')}:${String(input.start.getMinutes()).padStart(2, '0')}`;
    const r = await this.availability.checkAvailability({ staffId: input.staffId, date, timeSlot, durationHours: input.durationMinutes / 60 });
    if (!r.available) {
      const problem: SlotProblem =
        r.reason === 'slot_taken' ? 'taken' : r.reason === 'studio_closed' ? 'closed' : r.reason === 'invalid_staff_id' ? 'artist_unknown' : r.reason === 'date_in_past' ? 'past' : 'outside_hours';
      return { check: problem === 'taken' ? 'taken' : 'invalid', problem, alternatives: await this.alternatives(input, now) };
    }
    if (await this.softHeld(input, input.start)) return { check: 'taken', problem: 'taken', alternatives: await this.alternatives(input, now) };
    return { check: 'ok', problem: null, alternatives: [] };
  }

  /**
   * R10: a consultation with any artist. The slot goes to the first artist free at that time; when none is,
   * the alternatives of all artists together, nearest first.
   */
  async checkAmong(staffIds: string[], input: { start: Date; durationMinutes: number; requestId?: string; customerId?: string; now?: Date }): Promise<SlotCheck & { staffId: string | null }> {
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

  /** The free starts of the named days for any of these artists, each start once. */
  async freeOnDaysAmong(staffIds: string[], input: { dates: string[]; durationMinutes: number; requestId?: string; customerId?: string; now?: Date }): Promise<Date[]> {
    const all: Date[] = [];
    for (const staffId of staffIds) all.push(...(await this.freeOnDays({ ...input, staffId })));
    return uniqueSorted(all);
  }

  /** Free starts for a week from the asked day (or from tomorrow), without the soft-held ones, the closest three. */
  private async alternatives(input: { staffId: string; start: Date; durationMinutes: number; requestId?: string; customerId?: string }, now: Date): Promise<Date[]> {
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
    for (const s of free) if (s >= tomorrow && !(await this.softHeld(input, s))) open.push(s);
    return open;
  }

  private async softHeld(input: { staffId: string; durationMinutes: number; requestId?: string; customerId?: string }, start: Date): Promise<boolean> {
    const dayStart = new Date(start);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const holds = await this.requests.softHolds(input.staffId, dayStart, dayEnd, input.requestId);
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

function uniqueSorted(dates: Date[]): Date[] {
  return [...new Set(dates.map((d) => d.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
}

function startOfTomorrow(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d;
}
