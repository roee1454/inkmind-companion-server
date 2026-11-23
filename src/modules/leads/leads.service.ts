import { Injectable } from '@nestjs/common';
import { isAdminRole, type AuthUser } from '../../common/auth/auth-user.js';
import { CustomerRepository } from '../customers/customer.repository.js';
import type { LeadDto } from './leads.dto.js';

/** The leads board: every customer with the state of their conversation. A customer has at most one conversation. */
@Injectable()
export class LeadsService {
  constructor(private readonly repository: CustomerRepository) {}

  /** Admins see everyone; an artist sees the leads assigned to them and the unassigned ones. */
  async list(actor: AuthUser): Promise<LeadDto[]> {
    const customers = await this.repository.findLeads();
    const leads = customers.map((c): LeadDto => ({
      id: c.id,
      conversationId: c.conversation?.id ?? null,
      name: c.name,
      phone: c.phone,
      stage: c.conversation?.state ?? 'NEW',
      source: c.source,
      assignedStaffId: c.conversation?.assignedStaffId ?? null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
    return isAdminRole(actor.role)
      ? leads
      : leads.filter(
          (l) => l.assignedStaffId === actor.id || l.assignedStaffId === null,
        );
  }
}
