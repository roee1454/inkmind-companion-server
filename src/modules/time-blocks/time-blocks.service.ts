import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable } from '@nestjs/common';
import { isAdminRole, type AuthUser } from '../../common/auth/auth-user.js';
import { domainError } from '../../common/errors/domain-error.js';
import type { TimeBlock } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type {
  CreateTimeBlockDto,
  TimeBlockDto,
  TimeBlocksQueryDto,
} from './time-blocks.dto.js';

/** Time an artist is unavailable. Admins manage everyone's, an artist only their own. */
@Injectable()
export class TimeBlocksService {
  constructor(private readonly prisma: PrismaService) {}

  private conflicts(
    block: Pick<TimeBlock, 'staffId' | 'startTime' | 'endTime'>,
  ) {
    // Active appointments that start inside the block or run into it.
    return this.prisma.appointment
      .findMany({
        where: {
          staffId: block.staffId,
          status: { in: ACTIVE_APPOINTMENT_STATUSES },
          startTime: { lt: block.endTime },
        },
        select: { startTime: true, durationMinutes: true },
      })
      .then(
        (rows) =>
          rows.filter(
            (a) =>
              a.startTime.getTime() + a.durationMinutes * 60_000 >
              block.startTime.getTime(),
          ).length,
      );
  }

  private async toDto(block: TimeBlock): Promise<TimeBlockDto> {
    return {
      id: block.id,
      staffId: block.staffId,
      startTime: block.startTime.toISOString(),
      endTime: block.endTime.toISOString(),
      reason: block.reason,
      createdById: block.createdById,
      createdAt: block.createdAt.toISOString(),
      conflictingAppointments: await this.conflicts(block),
    };
  }

  async list(query: TimeBlocksQueryDto): Promise<TimeBlockDto[]> {
    const rows = await this.prisma.timeBlock.findMany({
      where: {
        staffId: query.staffId,
        endTime: query.from ? { gt: new Date(query.from) } : undefined,
        startTime: query.to ? { lt: new Date(query.to) } : undefined,
      },
      orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
    });
    return Promise.all(rows.map((r) => this.toDto(r)));
  }

  async create(
    dto: CreateTimeBlockDto,
    actor: AuthUser,
  ): Promise<TimeBlockDto> {
    if (!isAdminRole(actor.role) && dto.staffId !== actor.id)
      throw domainError(403, 'forbidden', 'אפשר לחסום זמן רק ביומן שלך.');
    const staff = await this.prisma.staff.findUnique({
      where: { id: dto.staffId },
    });
    if (!staff) throw domainError(404, 'staff_not_found', 'איש הצוות לא נמצא.');
    const block = await this.prisma.timeBlock.create({
      data: {
        staffId: dto.staffId,
        startTime: new Date(dto.startTime),
        endTime: new Date(dto.endTime),
        reason: dto.reason || null,
        createdById: actor.id,
      },
    });
    return this.toDto(block);
  }

  async remove(id: string, actor: AuthUser): Promise<void> {
    const block = await this.prisma.timeBlock.findUnique({ where: { id } });
    if (!block)
      throw domainError(404, 'time_block_not_found', 'החסימה לא נמצאה.');
    if (!isAdminRole(actor.role) && block.staffId !== actor.id)
      throw domainError(403, 'forbidden', 'אפשר להסיר רק חסימה של היומן שלך.');
    await this.prisma.timeBlock.delete({ where: { id } });
  }
}
