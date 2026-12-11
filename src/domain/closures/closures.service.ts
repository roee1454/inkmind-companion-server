import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { StudioClosure } from '../../generated/prisma/client.js';
import { HebcalClient } from '../../integrations/hebcal/hebcal.client.js';
import type { HebcalHoliday } from '../../integrations/hebcal/hebcal.parse.js';
import {
  holidayEntries,
  holidayKeyOnDate,
  upcomingClosingDays,
  type HolidayEntry,
} from './holidays.rules.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type {
  ClosureDto,
  CreateClosureDto,
  UpdateClosureDto,
} from './closures.dto.js';
import {
  formatDateOnly,
  matchClosureForDate,
  parseDateOnly,
} from './closures.rules.js';

/** Hebrew holidays move on the Gregorian calendar, so a holiday the studio closes for gets a closure on each of its real dates for ten years ahead. */
const HOLIDAY_YEARS_AHEAD = 10;

const toDto = (row: StudioClosure): ClosureDto => ({
  id: row.id,
  date: formatDateOnly(row.date),
  reason: row.reason,
  isRecurring: row.isRecurring,
  source: row.source,
  holidayKey: row.holidayKey,
});
const dateOf = (value: string): Date => parseDateOnly(value) as Date;
const notFound = () => domainError('closure_not_found');

@Injectable()
export class ClosuresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hebcal: HebcalClient,
  ) {}

  async list(): Promise<ClosureDto[]> {
    return (
      await this.prisma.studioClosure.findMany({ orderBy: { date: 'asc' } })
    ).map(toDto);
  }

  async create(dto: CreateClosureDto): Promise<ClosureDto> {
    return toDto(
      await this.prisma.studioClosure.create({
        data: {
          date: dateOf(dto.date),
          reason: dto.reason || null,
          isRecurring: dto.isRecurring,
          source: dto.source,
        },
      }),
    );
  }

  /**
   * Creates many closures at once (the holiday picker adds one per year). Idempotent: a closure that
   * already exists for the same date and kind is skipped, so picking the same holiday twice adds nothing.
   * Returns only what was created.
   */
  async createMany(items: CreateClosureDto[]): Promise<ClosureDto[]> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.studioClosure.findMany({
        select: { date: true, isRecurring: true, source: true },
      });
      const seen = new Set(
        existing.map(
          (e) => `${formatDateOnly(e.date)}|${e.isRecurring}|${e.source}`,
        ),
      );
      const created: StudioClosure[] = [];
      for (const item of items) {
        const key = `${item.date}|${item.isRecurring}|${item.source}`;
        if (seen.has(key)) continue;
        seen.add(key);
        created.push(
          await tx.studioClosure.create({
            data: {
              date: dateOf(item.date),
              reason: item.reason || null,
              isRecurring: item.isRecurring,
              source: item.source,
            },
          }),
        );
      }
      return created.map(toDto);
    });
  }

  async update(id: string, dto: UpdateClosureDto): Promise<ClosureDto> {
    const updated = await this.prisma.studioClosure.updateManyAndReturn({
      where: { id },
      data: {
        date: dto.date === undefined ? undefined : dateOf(dto.date),
        reason: dto.reason === undefined ? undefined : dto.reason || null,
      },
    });
    if (updated.length === 0) throw notFound();
    return toDto(updated[0]!);
  }

  /** Sets one reason on several closures, e.g. every year's occurrence of a holiday. */
  async updateGroupReason(
    ids: string[],
    reason: string | null,
  ): Promise<ClosureDto[]> {
    return (
      await this.prisma.studioClosure.updateManyAndReturn({
        where: { id: { in: ids } },
        data: { reason: reason || null },
      })
    ).map(toDto);
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.studioClosure.deleteMany({
      where: { id },
    });
    if (count === 0) throw notFound();
  }

  /** Whether the studio is closed on `dateStr` (`YYYY-MM-DD`). Used by the booking gate for the bot and for staff. */
  async isClosedOn(
    dateStr: string,
  ): Promise<{ closed: boolean; reason: string | null }> {
    const rows = await this.prisma.studioClosure.findMany();
    return matchClosureForDate(
      rows.map((r) => ({
        date: formatDateOnly(r.date),
        reason: r.reason,
        isRecurring: r.isRecurring,
      })),
      dateStr,
    );
  }

  /**
   * The holidays once each, year-free. Also the moment closed holidays catch up with the calendar (see
   * `syncHolidayClosures`), so the screen that lists them keeps the years ahead covered.
   */
  async holidays(includeMinor: boolean): Promise<HolidayEntry[]> {
    const all = await this.holidayWindow();
    const closedKeys = await this.syncHolidayClosures(all);
    return holidayEntries(all, todayUtc(), closedKeys, includeMinor);
  }

  /** Closes the studio on every day of a holiday, in each of the next ten years. Idempotent. */
  async closeHoliday(key: string): Promise<HolidayEntry> {
    const all = await this.holidayWindow();
    const days = upcomingClosingDays(all, key, todayUtc());
    if (days.length === 0) throw domainError('holiday_not_found');
    const closedKeys = await this.syncHolidayClosures(all);
    await this.prisma.studioClosure.createMany({
      data: days.map((d) => ({
        date: dateOf(d.date),
        reason: d.name,
        source: 'hebcal' as const,
        holidayKey: key,
      })),
      skipDuplicates: true,
    });
    closedKeys.add(key);
    const entry = holidayEntries(all, todayUtc(), closedKeys, true).find(
      (e) => e.key === key,
    );
    return entry as HolidayEntry;
  }

  /** Removes the closures of a holiday in every year. */
  async openHoliday(key: string): Promise<void> {
    const { count } = await this.prisma.studioClosure.deleteMany({
      where: { holidayKey: key },
    });
    if (count === 0) throw domainError('holiday_not_found');
  }

  /** Hebcal for ten years, minor holidays included: the picker filters, and a closed minor holiday still has to be found. */
  private holidayWindow(): Promise<HebcalHoliday[]> {
    return this.hebcal.fetchHolidays(
      new Date().getUTCFullYear(),
      HOLIDAY_YEARS_AHEAD,
      true,
    );
  }

  /**
   * Keeps the holidays the studio closes for in step with the calendar, and returns their keys:
   * - Closures that came from the old picker (a Hebcal date with no key) are matched to their holiday by date.
   * - Each closed holiday gets the years that have come into the ten-year window since it was closed. Only
   *   dates after its last closure are added, so a day deleted by hand stays deleted.
   * The booking gate never calls Hebcal: it reads these rows.
   */
  private async syncHolidayClosures(
    all: readonly HebcalHoliday[],
  ): Promise<Set<string>> {
    const legacy = await this.prisma.studioClosure.findMany({
      where: { source: 'hebcal', holidayKey: null, isRecurring: false },
    });
    const taken = new Set(
      (
        await this.prisma.studioClosure.findMany({
          where: { holidayKey: { not: null } },
          select: { holidayKey: true, date: true },
        })
      ).map((r) => `${r.holidayKey}|${formatDateOnly(r.date)}`),
    );
    for (const row of legacy) {
      const date = formatDateOnly(row.date);
      const key = holidayKeyOnDate(all, date);
      if (!key || taken.has(`${key}|${date}`)) continue;
      taken.add(`${key}|${date}`);
      await this.prisma.studioClosure.update({
        where: { id: row.id },
        data: { holidayKey: key },
      });
    }

    const last = await this.prisma.studioClosure.groupBy({
      by: ['holidayKey'],
      where: { holidayKey: { not: null } },
      _max: { date: true },
    });
    for (const { holidayKey, _max } of last) {
      if (!holidayKey || !_max.date) continue;
      const after = formatDateOnly(_max.date);
      const more = upcomingClosingDays(all, holidayKey, todayUtc()).filter(
        (d) => d.date > after,
      );
      if (more.length === 0) continue;
      await this.prisma.studioClosure.createMany({
        data: more.map((d) => ({
          date: dateOf(d.date),
          reason: d.name,
          source: 'hebcal' as const,
          holidayKey,
        })),
        skipDuplicates: true,
      });
    }
    return new Set(last.flatMap((l) => (l.holidayKey ? [l.holidayKey] : [])));
  }
}

const todayUtc = (): string => new Date().toISOString().slice(0, 10);
