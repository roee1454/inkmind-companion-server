import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { toLedgerAppointment } from './ledger/ledger.mapper.js';
import { computeProjectPositions } from './stage/position.rules.js';
import { pickActiveProject } from './inquiry/active-project.rules.js';
import { PipelineService } from './pipeline/pipeline.service.js';
import { ProjectFilesService } from './files/project-files.service.js';
import { canManageProject } from './project-access.rules.js';
import type {
  OpenProjectsQueryDto,
  ProjectDetailsDto,
} from './projects.dto.js';

const notFound = () => domainError('project_not_found');

/** Reads of projects: the panel, the open list, the active piece of a conversation, the lifecycle input. */
@Injectable()
export class ProjectReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: PipelineService,
    private readonly files: ProjectFilesService,
  ) {}

  /** A customer's projects that are neither completed nor lost, newest activity first. */
  async listOpen(query: OpenProjectsQueryDto) {
    const projects = await this.prisma.project.findMany({
      where: {
        customerId: query.customerId,
        stage: { notIn: ['completed', 'lost'] },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, stage: true },
    });
    return projects.map((p) => ({
      id: p.id,
      title: p.title || 'ללא כותרת',
      stage: p.stage,
    }));
  }

  /** The conversation header's project chip: the customer's active piece, as the board shows it. */
  async activeForConversation(conversationId: string, actor: AuthUser) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { customerId: true },
    });
    if (!conversation) throw domainError('conversation_not_found');
    const { projects } = await this.pipeline.load(actor, {
      customerId: conversation.customerId,
    });
    return pickActiveProject(projects);
  }

  async details(id: string, actor: AuthUser): Promise<ProjectDetailsDto> {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: { customer: { select: { id: true, name: true, phone: true } } },
    });
    if (!project) throw notFound();
    const [appointments, siblings, elsewhere] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { projectId: id },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.project.findMany({
        where: { customerId: project.customerId, id: { not: id } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.appointment.findMany({
        where: { customerId: project.customerId, projectId: { not: id } },
        orderBy: { startTime: 'desc' },
      }),
    ]);
    const titles = new Map(siblings.map((p) => [p.id, p.title || 'ללא כותרת']));
    const ledger = appointments.map((a) => toLedgerAppointment(a));
    const positions = computeProjectPositions(
      ledger.map((a) => ({ ...a, projectId: id })),
    );
    return {
      id: project.id,
      title: project.title ?? '',
      stage: project.stage,
      stageChangedAt: project.stageChangedAt?.toISOString() ?? null,
      lostReason: project.lostReason,
      lostNote: project.lostNote,
      quoteMin: project.quoteMin,
      quoteMax: project.quoteMax,
      estimatedSessions: project.estimatedSessions,
      customer: project.customer,
      canManage: canManageProject(actor, project),
      timeline: ledger.map((a) => ({
        id: a.id,
        kind: a.kind,
        status: a.status,
        startTime: a.startTime,
        projectPosition: positions.get(a.id) ?? null,
      })),
      otherProjects: siblings.map((p) => ({
        id: p.id,
        title: titles.get(p.id) ?? '',
        stage: p.stage,
      })),
      attachable: elsewhere.map((a) => ({
        id: a.id,
        kind: a.kind,
        status: a.status,
        startTime: a.startTime.toISOString(),
        projectTitle: titles.get(a.projectId) || 'ללא פרויקט',
      })),
      primaryStaffId: project.primaryStaffId,
      reschedules: await this.reschedules(appointments.map((a) => a.id)),
      files: await this.files.forProject(id, appointments),
    };
  }

  private async reschedules(
    appointmentIds: string[],
  ): Promise<ProjectDetailsDto['reschedules']> {
    if (appointmentIds.length === 0) return [];
    const rows = await this.prisma.stateTransition.findMany({
      where: {
        entity: 'appointments',
        entityId: { in: appointmentIds },
        reason: { startsWith: 'rescheduled' },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.flatMap((row) => {
      const meta = row.meta;
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return [];
      const { from_start: fromStart, to_start: toStart } = meta;
      if (typeof fromStart !== 'string' || typeof toStart !== 'string')
        return [];
      return [
        {
          appointmentId: row.entityId,
          fromStart,
          toStart,
          actor: row.actor ?? '',
          at: row.createdAt.toISOString(),
        },
      ];
    });
  }

  /**
   * What `deriveCustomerLifecycle` needs: each customer's projects and the dates of their completed
   * sessions. It reads every project and session, not only one artist's: the lifecycle is a fact
   * about the customer.
   */
  async forLifecycle(customerIds: string[]) {
    const [projects, sessions] = await Promise.all([
      this.prisma.project.findMany({
        where: { customerId: { in: customerIds } },
        select: { id: true, customerId: true, stage: true, createdAt: true },
      }),
      this.prisma.appointment.findMany({
        where: {
          kind: 'session',
          status: 'completed',
          project: { customerId: { in: customerIds } },
        },
        select: { projectId: true, startTime: true },
      }),
    ]);
    return { projects, sessions };
  }
}
