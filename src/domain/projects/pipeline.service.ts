import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  toLedgerAppointment,
  toLedgerPayment,
} from './project-ledger.mapper.js';
import { kindOf } from '../conversations/appointment-kind.rules.js';
import {
  buildPipeline,
  type PipelineData,
  type PipelineInput,
} from './pipeline.rules.js';

/** Loads what the leads board shows; the shaping and permissions live in `buildPipeline`. */
@Injectable()
export class PipelineService {
  constructor(private readonly prisma: PrismaService) {}

  /** Everything, or one customer's slice of it (the customer card reuses the board's rows on purpose). */
  async load(
    viewer: Pick<AuthUser, 'id' | 'role'>,
    options: { customerId?: string; now?: Date } = {},
  ): Promise<PipelineData> {
    const { customerId } = options;
    const projectFilter: Prisma.ProjectWhereInput = customerId
      ? { customerId }
      : {};
    const [projects, customers, conversations, appointments, payments, staff] =
      await Promise.all([
        this.prisma.project.findMany({ where: projectFilter }),
        this.prisma.customer.findMany({
          where: customerId ? { id: customerId } : {},
          select: {
            id: true,
            name: true,
            phone: true,
            source: true,
            updatedAt: true,
          },
        }),
        this.prisma.conversation.findMany({
          where: customerId ? { customerId } : {},
          select: { id: true, customerId: true, assignedStaffId: true },
          orderBy: { updatedAt: 'desc' },
        }),
        this.prisma.appointment.findMany({
          where: { project: projectFilter },
        }),
        this.prisma.payment.findMany({ where: { project: projectFilter } }),
        this.prisma.staff.findMany({ select: { id: true, name: true } }),
      ]);

    const input: PipelineInput = {
      projects: projects.map((p) => ({
        id: p.id,
        customer: p.customerId,
        title: p.title ?? '',
        stage: p.stage,
        stageChangedAt: p.stageChangedAt?.toISOString() ?? null,
        primaryStaff: p.primaryStaffId,
        quoteMin: p.quoteMin,
        quoteMax: p.quoteMax,
        estimatedSessions: p.estimatedSessions,
        lostReason: p.lostReason,
        lostNote: p.lostNote,
      })),
      customers: customers.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        source: c.source,
        updatedAt: c.updatedAt.toISOString(),
      })),
      // The latest conversation only: buildPipeline keeps one per customer.
      conversations: conversations.map((c) => ({
        id: c.id,
        customer: c.customerId,
        assignedStaff: c.assignedStaffId,
      })),
      appointments: appointments.flatMap((a) =>
        a.projectId
          ? [
              {
                ...toLedgerAppointment({ ...a, kind: kindOf(a) }),
                project: a.projectId,
                staff: a.staffId,
              },
            ]
          : [],
      ),
      payments: payments.map((p) => ({
        ...toLedgerPayment(p),
        project: p.projectId,
      })),
      staffNames: Object.fromEntries(staff.map((s) => [s.id, s.name])),
    };
    return buildPipeline(input, viewer, options.now ?? new Date());
  }
}
