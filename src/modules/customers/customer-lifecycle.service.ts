import { Injectable } from '@nestjs/common';
import { ProjectReadService } from '../projects/project-read.service.js';
import { ProjectPolicyService } from '../../domain/settings/project-policy/project-policy.service.js';
import {
  deriveCustomerLifecycle,
  type CustomerLifecycle,
  type LifecycleProject,
} from './customer-lifecycle.rules.js';

/** Customers' lifecycle, derived from their projects and completed sessions on every read. */
@Injectable()
export class CustomerLifecycleService {
  constructor(
    private readonly projects: ProjectReadService,
    private readonly projectPolicy: ProjectPolicyService,
  ) {}

  async loadFor(
    customerIds: string[],
    now: Date = new Date(),
  ): Promise<Map<string, CustomerLifecycle>> {
    if (customerIds.length === 0) return new Map();
    const [{ projects, sessions }, policy] = await Promise.all([
      this.projects.forLifecycle(customerIds),
      this.projectPolicy.resolved(),
    ]);

    const sessionDatesByProject = new Map<string, string[]>();
    for (const session of sessions) {
      if (!session.projectId) continue;
      const dates = sessionDatesByProject.get(session.projectId) ?? [];
      dates.push(session.startTime.toISOString());
      sessionDatesByProject.set(session.projectId, dates);
    }
    const byCustomer = new Map<string, LifecycleProject[]>();
    for (const project of projects) {
      const list = byCustomer.get(project.customerId) ?? [];
      list.push({
        stage: project.stage,
        createdAt: project.createdAt.toISOString(),
        sessionDates: sessionDatesByProject.get(project.id) ?? [],
      });
      byCustomer.set(project.customerId, list);
    }
    return new Map(
      customerIds.map((id) => [
        id,
        deriveCustomerLifecycle(
          byCustomer.get(id) ?? [],
          now,
          policy.dormantAfterMonths,
        ),
      ]),
    );
  }
}
