import { Injectable } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type { ConversationState } from '../../generated/prisma/enums.js';
import { Prisma, type Customer } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export const phoneTakenError = () =>
  domainError(
    409,
    'phone_taken',
    'מספר טלפון כבר קיים במערכת (חייב להיות ייחודי).',
  );

export interface KeysetCursor {
  updatedAt: Date;
  id: string;
}

export interface CustomerLeadRecord {
  id: string;
  name: string | null;
  phone: string;
  source: string | null;
  createdAt: Date;
  updatedAt: Date;
  conversation: {
    id: string;
    state: ConversationState;
    assignedStaffId: string | null;
  } | null;
}

@Injectable()
export class CustomerRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Keyset pagination: finds rows ordered by updatedAt desc, id desc.
   * Takes `limit + 1` to check if there is a next page.
   */
  async findRecentPage(
    where: Prisma.CustomerWhereInput,
    limit: number,
    afterCursor: KeysetCursor | null,
  ): Promise<Customer[]> {
    return this.prisma.customer.findMany({
      where: afterCursor
        ? {
            AND: [
              where,
              {
                OR: [
                  { updatedAt: { lt: afterCursor.updatedAt } },
                  { updatedAt: afterCursor.updatedAt, id: { lt: afterCursor.id } },
                ],
              },
            ],
          }
        : where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  /**
   * Fetches all visible rows for in-memory Hebrew sorting or search matching.
   */
  async findAllMatching(
    where: Prisma.CustomerWhereInput,
  ): Promise<Customer[]> {
    return this.prisma.customer.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
  }

  async findById(
    id: string,
    visibilityWhere?: Prisma.CustomerWhereInput,
  ): Promise<Customer | null> {
    return this.prisma.customer.findFirst({
      where: {
        AND: [{ id }, visibilityWhere ?? {}],
      },
    });
  }

  async create(
    data: Prisma.CustomerUncheckedCreateInput,
  ): Promise<Customer> {
    return this.prisma.customer
      .create({ data })
      .catch(this.rethrowUniqueConflict);
  }

  async update(
    id: string,
    data: Prisma.CustomerUncheckedUpdateInput,
  ): Promise<Customer> {
    return this.prisma.customer
      .update({ where: { id }, data })
      .catch(this.rethrowUniqueConflict);
  }

  /**
   * Fetches every customer along with their conversation state for the leads board.
   */
  async findLeads(): Promise<CustomerLeadRecord[]> {
    return this.prisma.customer.findMany({
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        name: true,
        phone: true,
        source: true,
        createdAt: true,
        updatedAt: true,
        conversation: {
          select: { id: true, state: true, assignedStaffId: true },
        },
      },
    });
  }

  private rethrowUniqueConflict(error: unknown): never {
    throw isUniqueViolation(error) ? phoneTakenError() : error;
  }
}
