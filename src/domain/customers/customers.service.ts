import { Injectable } from '@nestjs/common';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { toCanonicalE164Phone } from '../../platform/common/phone/phone.js';
import { toYmd } from '../../platform/common/time/date-utils.js';
import { Prisma, type Customer } from '../../generated/prisma/client.js';
import { EventsService } from '../../platform/events/events.service.js';
import { isUniqueViolation } from '../../platform/prisma/prisma-errors.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import { CustomerBlacklist } from './blacklist/blacklist.service.js';
import { CustomerLifecycleService } from './lifecycle/lifecycle.service.js';
import type {
  BlacklistCustomerDto,
  CustomerDto,
  CustomerListDto,
  CreateCustomerDto,
  CustomersQueryDto,
  UpdateCustomerDto,
} from './customers.dto.js';
import {
  decodeCursor,
  encodeCursor,
} from '../../platform/common/pagination/cursor.js';
import { matchesCustomerSearch, sortByName } from './customers.rules.js';
import type { CustomerLifecycle } from './lifecycle/lifecycle.rules.js';

type CustomerFields = Partial<
  Omit<Prisma.CustomerUncheckedCreateInput, 'id' | 'createdAt' | 'updatedAt'>
>;

const phoneTaken = () => domainError('phone_taken');
const notFound = () => domainError('customer_not_found');
const blank = (value: string | null | undefined): string | null =>
  value?.trim() || null;

@Injectable()
export class CustomersService {
  /** Deletes the customer; the database cascades their rows. The caller runs the appointment rules first, inside the same transaction. */
  async remove(tx: Tx, customerId: string): Promise<void> {
    await tx.customer.delete({ where: { id: customerId } });
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: CustomerLifecycleService,
    private readonly events: EventsService,
    private readonly blacklisted: CustomerBlacklist,
  ) {}

  /**
   * Admins see every customer; an artist sees the customers they talk to or have an appointment with.
   * Plain `recent` listing pages by keyset; searching or sorting by name works on the whole visible set
   * (a studio's customer list is small) and pages by offset, so phone search keeps the old app's rules.
   * The blacklist (BC-102) is listed the same way, the last customer marked first.
   */
  async list(
    query: CustomersQueryDto,
    actor: AuthUser,
  ): Promise<CustomerListDto> {
    const where: Prisma.CustomerWhereInput = {
      AND: [
        this.visibleTo(actor),
        query.updatedSince
          ? { updatedAt: { gt: new Date(query.updatedSince) } }
          : {},
        query.blacklisted === undefined
          ? {}
          : { blacklistedAt: query.blacklisted === 'true' ? { not: null } : null },
      ],
    };
    const blacklist = query.blacklisted === 'true';

    if (!query.q && query.sort === 'recent' && !blacklist) {
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      if (query.cursor && !after) throw domainError('invalid_cursor');
      const rows = await this.prisma.customer.findMany({
        where: after
          ? {
              AND: [
                where,
                {
                  OR: [
                    { updatedAt: { lt: after.updatedAt } },
                    { updatedAt: after.updatedAt, id: { lt: after.id } },
                  ],
                },
              ],
            }
          : where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        items: await this.toDtos(page),
        nextCursor:
          rows.length > query.limit && last
            ? encodeCursor(last.updatedAt, last.id)
            : null,
      };
    }

    const all = await this.prisma.customer.findMany({
      where,
      orderBy: [
        blacklist ? { blacklistedAt: 'desc' } : { updatedAt: 'desc' },
        { id: 'desc' },
      ],
    });
    const matching = all.filter((c) => matchesCustomerSearch(c, query.q ?? ''));
    const ordered = query.sort === 'name' ? sortByName(matching) : matching;
    const offset = query.cursor ? Number.parseInt(query.cursor, 10) : 0;
    if (!Number.isInteger(offset) || offset < 0)
      throw domainError('invalid_cursor');
    const page = ordered.slice(offset, offset + query.limit);
    return {
      items: await this.toDtos(page),
      nextCursor:
        offset + query.limit < ordered.length
          ? String(offset + query.limit)
          : null,
    };
  }

  async get(id: string, actor: AuthUser): Promise<CustomerDto> {
    const row = await this.prisma.customer.findFirst({
      where: { AND: [{ id }, this.visibleTo(actor)] },
    });
    if (!row) throw notFound();
    return (await this.toDtos([row]))[0]!;
  }

  async create(dto: CreateCustomerDto): Promise<CustomerDto> {
    const row = await this.prisma.customer
      .create({
        data: { ...this.toData(dto), phone: toCanonicalE164Phone(dto.phone) },
      })
      .catch(rethrowPhoneTaken);
    this.events.emit({ type: 'customer.updated', customerId: row.id });
    return (await this.toDtos([row]))[0]!;
  }

  async update(
    id: string,
    dto: UpdateCustomerDto,
    actor: AuthUser,
  ): Promise<CustomerDto> {
    await this.get(id, actor);
    const row = await this.prisma.customer
      .update({ where: { id }, data: this.toData(dto) })
      .catch(rethrowPhoneTaken);
    this.events.emit({ type: 'customer.updated', customerId: id });
    return (await this.toDtos([row]))[0]!;
  }

  /** BC-102: puts a customer the member may see on the blacklist, or changes why they are on it. */
  async blacklist(
    id: string,
    dto: BlacklistCustomerDto,
    actor: AuthUser,
  ): Promise<CustomerDto> {
    await this.get(id, actor);
    const row = await this.blacklisted.mark(id, dto, actor.id);
    return (await this.toDtos([row]))[0]!;
  }

  /** Takes the customer off the blacklist; one who was not on it is returned as they are. */
  async unblacklist(id: string, actor: AuthUser): Promise<CustomerDto> {
    const current = await this.get(id, actor);
    const row = await this.blacklisted.clear(id, actor.id);
    return row ? (await this.toDtos([row]))[0]! : current;
  }

  /** A dated note goes on top of the customer's notes, so the newest reads first. */
  async addNote(customerId: string, note: string, now: Date): Promise<void> {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    const entry = `[${toYmd(now)}] ${note}`;
    await this.prisma.customer.update({
      where: { id: customerId },
      data: { notes: customer.notes ? `${entry}\n\n${customer.notes}` : entry },
    });
  }

  private visibleTo(actor: AuthUser): Prisma.CustomerWhereInput {
    return isAdminRole(actor.role)
      ? {}
      : {
          OR: [
            { conversation: { assignedStaffId: actor.id } },
            { appointments: { some: { staffId: actor.id } } },
          ],
        };
  }

  /** Empty text becomes null; fields left out stay as they are. Used for both create and update. */
  private toData(dto: CreateCustomerDto | UpdateCustomerDto): CustomerFields {
    return {
      phone:
        dto.phone === undefined ? undefined : toCanonicalE164Phone(dto.phone),
      name: dto.name === undefined ? undefined : blank(dto.name),
      email: dto.email === undefined ? undefined : blank(dto.email),
      source: dto.source === undefined ? undefined : blank(dto.source),
      isVip: dto.isVip,
      healthDeclarationSigned: dto.healthDeclarationSigned,
      healthDeclarationDate:
        dto.healthDeclarationDate === undefined
          ? undefined
          : dto.healthDeclarationDate
            ? new Date(dto.healthDeclarationDate)
            : null,
      healthDeclarationUrl:
        dto.healthDeclarationUrl === undefined
          ? undefined
          : blank(dto.healthDeclarationUrl),
      allergies: dto.allergies === undefined ? undefined : blank(dto.allergies),
      medicalNotes:
        dto.medicalNotes === undefined ? undefined : blank(dto.medicalNotes),
      healthDeclarationAnswers:
        dto.healthDeclarationAnswers === null
          ? Prisma.DbNull
          : dto.healthDeclarationAnswers,
    };
  }

  private async toDtos(rows: Customer[]): Promise<CustomerDto[]> {
    const lifecycles: Map<string, CustomerLifecycle> =
      await this.lifecycle.loadFor(rows.map((r) => r.id));
    const conversations = await this.prisma.conversation.findMany({
      where: { customerId: { in: rows.map((r) => r.id) } },
      select: { id: true, customerId: true },
    });
    const conversationOf = new Map(
      conversations.map((c) => [c.customerId, c.id]),
    );
    const markers = rows.flatMap((r) => r.blacklistedByStaffId ?? []);
    const markerName = new Map(
      markers.length
        ? (
            await this.prisma.staff.findMany({
              where: { id: { in: markers } },
              select: { id: true, name: true },
            })
          ).map((m) => [m.id, m.name])
        : [],
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone,
      email: row.email,
      source: row.source,
      isVip: row.isVip,
      chatId: conversationOf.get(row.id) ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      lifecycle: lifecycles.get(row.id) ?? 'lead',
      healthDeclarationSigned: row.healthDeclarationSigned,
      healthDeclarationDate: row.healthDeclarationDate?.toISOString() ?? null,
      healthDeclarationUrl: row.healthDeclarationUrl,
      allergies: row.allergies,
      medicalNotes: row.medicalNotes,
      healthDeclarationAnswers:
        (row.healthDeclarationAnswers as CustomerDto['healthDeclarationAnswers']) ??
        null,
      blacklist:
        row.blacklistedAt && row.blacklistReason && row.blacklistSource
          ? {
              reason: row.blacklistReason,
              note: row.blacklistNote,
              since: row.blacklistedAt.toISOString(),
              by: row.blacklistSource,
              staffId: row.blacklistedByStaffId,
              staffName: row.blacklistedByStaffId
                ? (markerName.get(row.blacklistedByStaffId) ?? null)
                : null,
            }
          : null,
    }));
  }
}

const rethrowPhoneTaken = (error: unknown): never => {
  throw isUniqueViolation(error) ? phoneTaken() : error;
};
