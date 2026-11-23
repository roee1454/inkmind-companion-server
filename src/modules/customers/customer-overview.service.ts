import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { toLedgerPayment } from '../appointments/appointment.mapper.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PipelineService } from '../projects/pipeline.service.js';
import type { CustomerOverviewDto } from './customer-overview.dto.js';
import { buildCustomerOverview } from './customer-overview.rules.js';
import { CustomersService } from './customers.service.js';

/**
 * One customer's slice of the pipeline plus their payments. It reuses the pipeline on purpose: the
 * card's project rows are then the same rows the projects board shows (stage, balance, session
 * count and the artist-visibility rule included) instead of a second copy of that logic.
 */
@Injectable()
export class CustomerOverviewService {
  constructor(
    private readonly pipeline: PipelineService,
    private readonly customers: CustomersService,
    private readonly payments: PaymentsService,
    private readonly conversations: ConversationsService,
  ) {}

  async overview(
    customerId: string,
    actor: AuthUser,
  ): Promise<CustomerOverviewDto> {
    await this.customers.get(customerId, actor); // 404 when missing or not visible to the artist
    const [{ projects }, payments, conversationId] = await Promise.all([
      this.pipeline.load(actor, { customerId }),
      this.payments.listForCustomer(customerId),
      this.conversations.findIdByCustomerId(customerId),
    ]);
    return buildCustomerOverview(
      projects,
      payments.map((p) => ({
        ...toLedgerPayment(p),
        project: p.projectId,
        createdAt: p.createdAt.toISOString(),
      })),
      conversationId,
    );
  }
}
