import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { CustomerLifecycleService } from '../../../domain/customers/lifecycle/lifecycle.service.js';

/** What the customer and project tools read about one person: the file on them, and their projects. */
@Injectable()
export class AssistantCustomerReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycles: CustomerLifecycleService,
  ) {}

  customer(id: string) {
    return this.prisma.customer.findUniqueOrThrow({ where: { id } });
  }

  project(id: string) {
    return this.prisma.project.findUniqueOrThrow({
      where: { id },
      include: { customer: true },
    });
  }

  /** The customer with their latest appointments, projects, conversation and lifecycle; null when there is none. */
  async file(customerId: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) return null;
    const [appointments, lifecycles, projects, conversation] =
      await Promise.all([
        this.prisma.appointment.findMany({
          where: { customerId },
          orderBy: { startTime: 'desc' },
          take: 10,
        }),
        this.lifecycles.loadFor([customerId]),
        this.prisma.project.findMany({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.conversation.findUnique({ where: { customerId } }),
      ]);
    return {
      customer,
      appointments,
      lifecycle: lifecycles.get(customerId) ?? 'lead',
      projects,
      conversation,
    };
  }
}
