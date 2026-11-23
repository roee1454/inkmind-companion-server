import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { StudioClosure } from '../../generated/prisma/client.js';
import { HebcalClient } from '../../integrations/hebcal/hebcal.client.js';
import type { HebcalHoliday } from '../../integrations/hebcal/hebcal.parse.js';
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

/** Hebrew holidays move on the Gregorian calendar, so "close forever" lists ten years of real dates. */
const HOLIDAY_YEARS_AHEAD = 10;

const toDto = (row: StudioClosure): ClosureDto => ({
  id: row.id,
  date: formatDateOnly(row.date),
  reason: row.reason,
  isRecurring: row.isRecurring,
  source: row.source,
});
const dateOf = (value: string): Date => parseDateOnly(value) as Date;
const notFound = () =>
  domainError(404, 'closure_not_found', 'יום הסגירה לא נמצא.');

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

  holidays(includeMinor: boolean): Promise<HebcalHoliday[]> {
    return this.hebcal.fetchHolidays(
      new Date().getUTCFullYear(),
      HOLIDAY_YEARS_AHEAD,
      includeMinor,
    );
  }
}
