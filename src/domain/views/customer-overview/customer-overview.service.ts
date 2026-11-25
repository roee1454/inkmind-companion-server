import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { toLedgerPayment } from '../../projects/ledger/ledger.mapper.js';
import { PipelineService } from '../../projects/pipeline/pipeline.service.js';
import type { CustomerOverviewDto } from './customer-overview.dto.js';
import { buildCustomerOverview } from './customer-overview.rules.js';
import { CustomersService } from '../../customers/customers.service.js';

/**
 * One customer's slice of the pipeline plus their payments. It reuses the pipeline on purpose: the
 * card's project rows are then the same rows the projects board shows (stage, balance, session
 * count and the artist-visibility rule included) instead of a second copy of that logic.
 */
@Injectable()
export class CustomerOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: PipelineService,
    private readonly customers: CustomersService,
  ) {}

  async overview(
    customerId: string,
    actor: AuthUser,
  ): Promise<CustomerOverviewDto> {
    await this.customers.get(customerId, actor); // 404 when missing or not visible to the artist
    const [{ projects }, payments, conversation] = await Promise.all([
      this.pipeline.load(actor, { customerId }),
      this.prisma.payment.findMany({ where: { project: { customerId } } }),
      this.prisma.conversation.findUnique({
        where: { customerId },
        select: { id: true },
      }),
    ]);
    return buildCustomerOverview(
      projects,
      payments.map((p) => ({
        ...toLedgerPayment(p),
        project: p.projectId,
        createdAt: p.createdAt.toISOString(),
      })),
      conversation?.id ?? null,
    );
  }
}
