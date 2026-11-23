import { Injectable } from '@nestjs/common';
import { isAdminRole, type AuthUser } from '../../common/auth/auth-user.js';
import { domainError } from '../../common/errors/domain-error.js';
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor.js';
import type { Prisma, Customer } from '../../generated/prisma/client.js';
import { EventsService } from '../../infra/events/events.service.js';
import { CustomerLifecycleService } from './customer-lifecycle.service.js';
import { CustomerRepository } from './customer.repository.js';
import {
  toCustomerCreateData,
  toCustomerDto,
  toCustomerUpdateData,
} from './customer.mapper.js';
import { matchesCustomerSearch, sortByName } from './customers.rules.js';
import type {
  CreateCustomerDto,
  CustomerDto,
  CustomerListDto,
  CustomersQueryDto,
  UpdateCustomerDto,
} from './customers.dto.js';
import type { CustomerLifecycle } from './customer-lifecycle.rules.js';

const notFound = () => domainError(404, 'customer_not_found', 'הלקוח לא נמצא.');
const invalidCursor = () => domainError(400, 'invalid_cursor', 'מצביע העמוד אינו תקין.');

@Injectable()
export class CustomersService {
  constructor(
    private readonly repository: CustomerRepository,
    private readonly lifecycle: CustomerLifecycleService,
    private readonly events: EventsService,
  ) {}

  /**
   * Admins see every customer; an artist sees the customers they talk to or have an appointment with.
   * Plain `recent` listing pages by keyset; searching or sorting by name works on the whole visible set
   * (a studio's customer list is small) and pages by offset, so phone search keeps the old app's rules.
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
      ],
    };

    if (!query.q && query.sort === 'recent') {
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      if (query.cursor && !after) throw invalidCursor();

      const rows = await this.repository.findRecentPage(
        where,
        query.limit,
        after,
      );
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

    const all = await this.repository.findAllMatching(where);
    const matching = all.filter((c) => matchesCustomerSearch(c, query.q ?? ''));
    const ordered = query.sort === 'name' ? sortByName(matching) : matching;

    const offset = query.cursor ? Number.parseInt(query.cursor, 10) : 0;
    if (!Number.isInteger(offset) || offset < 0) throw invalidCursor();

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
    const row = await this.repository.findById(id, this.visibleTo(actor));
    if (!row) throw notFound();
    return (await this.toDtos([row]))[0]!;
  }

  async create(dto: CreateCustomerDto): Promise<CustomerDto> {
    const data = toCustomerCreateData(dto);
    const row = await this.repository.create(data);
    this.events.emit({ type: 'customer.updated', customerId: row.id });
    return (await this.toDtos([row]))[0]!;
  }

  async update(
    id: string,
    dto: UpdateCustomerDto,
    actor: AuthUser,
  ): Promise<CustomerDto> {
    await this.get(id, actor);
    const data = toCustomerUpdateData(dto);
    const row = await this.repository.update(id, data);
    this.events.emit({ type: 'customer.updated', customerId: id });
    return (await this.toDtos([row]))[0]!;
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

  private async toDtos(rows: Customer[]): Promise<CustomerDto[]> {
    if (rows.length === 0) return [];
    const lifecycles: Map<string, CustomerLifecycle> =
      await this.lifecycle.loadFor(rows.map((r) => r.id));

    return rows.map((row) =>
      toCustomerDto(row, lifecycles.get(row.id) ?? 'lead'),
    );
  }
}
