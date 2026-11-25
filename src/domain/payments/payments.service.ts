import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { computeProjectBalance } from '../projects/ledger/balance.rules.js';
import {
  toLedgerAppointment,
  toLedgerPayment,
} from '../projects/ledger/ledger.mapper.js';
import { ProjectPolicyService } from '../settings/project-policy/project-policy.service.js';
import type { ProjectFinanceDto } from './payments.dto.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: ProjectPolicyService,
  ) {}

  async finance(projectId: string): Promise<ProjectFinanceDto> {
    const [project, appointments, payments, policy] = await Promise.all([
      this.prisma.project.findUnique({ where: { id: projectId } }),
      this.prisma.appointment.findMany({
        where: { projectId },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.payment.findMany({
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.policy.resolved(),
    ]);
    if (!project)
      throw domainError(404, 'project_not_found', 'הפרויקט לא נמצא.');
    const ledgerAppointments = appointments.map(toLedgerAppointment);
    const ledgerPayments = payments.map(toLedgerPayment);
    return {
      projectId,
      title: project.title ?? '',
      appointments: ledgerAppointments,
      payments: ledgerPayments,
      balance: computeProjectBalance(ledgerAppointments, ledgerPayments),
      quoteMin: project.quoteMin,
      quoteMax: project.quoteMax,
      estimatedSessions: project.estimatedSessions,
      depositApplication: policy.depositApplication,
    };
  }
}
