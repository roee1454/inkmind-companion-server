import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Project } from '../../generated/prisma/client.js';
import { EventsService } from '../../platform/events/events.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { attribution } from '../appointments/appointment.rules.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { canManageProject } from './project-access.js';
import { ProjectReadService } from './project-read.service.js';
import type {
  MarkLostDto,
  ProjectDetailsDto,
  UpdateProjectDto,
} from './projects.dto.js';
import { ProjectStageService } from './project-stage.service.js';

const notFound = () =>
  domainError(404, 'project_not_found', 'הפרויקט כבר לא קיים. רעננו את הדף.');
const forbidden = () =>
  domainError(403, 'forbidden', 'אין הרשאה לעדכן פרויקט של מקעקע אחר.');

/**
 * The milestones a project's stage can't infer from its appointments (a quote was sent, the
 * customer was lost, the piece is finished), the project panel, and moving appointments between
 * projects. The stage itself is derived by `ProjectStageService`.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stage: ProjectStageService,
    private readonly writer: AppointmentWriter,
    private readonly read: ProjectReadService,
    private readonly events: EventsService,
  ) {}

  async markLost(
    id: string,
    dto: MarkLostDto,
    actor: AuthUser,
    now = new Date(),
  ): Promise<ProjectDetailsDto> {
    const project = await this.loadManaged(id, actor);
    if (project.lostAt)
      throw domainError(
        409,
        'project_already_lost',
        'הפרויקט כבר מסומן כאבוד.',
      );
    await this.prisma.$transaction(async (tx) => {
      await this.stage.assertCanBeLost(tx, id, now);
      await tx.project.update({
        where: { id },
        data: {
          lostAt: now,
          lostReason: dto.reason,
          lostNote: dto.note?.trim() || null,
        },
      });
      await this.stage.refresh(
        tx,
        [id],
        { actor: 'staff', reason: `marked_lost:${dto.reason}` },
        now,
      );
    });
    return this.changed(project, actor);
  }

  /** Undoes "lost" or "completed": the stage goes back to whatever the appointments say. */
  async reopen(id: string, actor: AuthUser): Promise<ProjectDetailsDto> {
    const project = await this.loadManaged(id, actor);
    if (!project.lostAt && !project.completedAt)
      throw domainError(409, 'project_already_open', 'הפרויקט כבר פתוח.');
    await this.prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id },
        data: {
          lostAt: null,
          lostReason: null,
          lostNote: null,
          completedAt: null,
        },
      });
      await this.stage.refresh(tx, [id], {
        actor: 'staff',
        reason: 'reopened',
      });
    });
    return this.changed(project, actor);
  }

  /** For the exceptions; the usual way a project completes is closing its last session. */
  async complete(
    id: string,
    actor: AuthUser,
    now = new Date(),
  ): Promise<ProjectDetailsDto> {
    const project = await this.loadManaged(id, actor);
    if (project.completedAt)
      throw domainError(409, 'project_already_completed', 'הפרויקט כבר הושלם.');
    if (project.lostAt)
      throw domainError(
        409,
        'project_is_lost',
        'הפרויקט מסומן כאבוד. יש לפתוח אותו מחדש קודם.',
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.project.update({ where: { id }, data: { completedAt: now } });
      await this.stage.refresh(
        tx,
        [id],
        { actor: 'staff', reason: 'completed_manually' },
        now,
      );
    });
    return this.changed(project, actor);
  }

  /** A price range was sent to the customer; call only after the message actually went out. */
  async recordQuote(
    projectId: string,
    quote: {
      min: number;
      max: number;
      /** undefined leaves the estimate as it was; null = not known yet. */
      estimatedSessions?: number | null;
    },
    now = new Date(),
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: projectId },
        data: {
          quoteMin: quote.min,
          quoteMax: quote.max,
          estimatedSessions: quote.estimatedSessions,
          quoteSentAt: now,
        },
      });
      await this.stage.refresh(
        tx,
        [projectId],
        { actor: 'staff', reason: 'price_quote_sent' },
        now,
      );
    });
  }

  /** Name, quote and session estimate. Editing the quote isn't "sending" it, so the stage stays. */
  async update(
    id: string,
    dto: UpdateProjectDto,
    actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    const project = await this.loadManaged(id, actor);
    const quoteMin =
      dto.quoteMin === undefined ? project.quoteMin : dto.quoteMin;
    const quoteMax =
      dto.quoteMax === undefined ? project.quoteMax : dto.quoteMax;
    if (quoteMin !== null && quoteMax !== null && quoteMin > quoteMax)
      throw domainError(
        400,
        'quote_range_invalid',
        'המחיר המינימלי גבוה מהמקסימלי.',
      );
    await this.prisma.project.update({
      where: { id },
      data: {
        title: dto.title,
        quoteMin: dto.quoteMin,
        quoteMax: dto.quoteMax,
        estimatedSessions: dto.estimatedSessions,
      },
    });
    return this.changed(project, actor);
  }

  /**
   * Files an appointment under another project of the same customer, or a new one: both fixing a
   * misfiled appointment and attaching one to the project whose panel is open. Both projects'
   * stages are re-derived.
   */
  async moveAppointment(
    appointmentId: string,
    target: string | 'new',
    actor: AuthUser,
  ): Promise<{ projectId: string }> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    if (!appointment)
      throw domainError(
        404,
        'appointment_not_found',
        'התור כבר לא קיים. רעננו את הדף.',
      );
    // An appointment with no project yet (created before projects existed) has nothing to guard.
    if (appointment.projectId)
      await this.loadManaged(appointment.projectId, actor);
    if (target !== 'new') {
      const project = await this.loadManaged(target, actor);
      if (project.customerId !== appointment.customerId)
        throw domainError(
          400,
          'project_customer_mismatch',
          'אפשר להעביר תור רק לפרויקט של אותו לקוח.',
        );
    }

    const projectId = await this.prisma.$transaction(async (tx) => {
      const destination =
        target === 'new'
          ? (
              await tx.project.create({
                data: {
                  customerId: appointment.customerId,
                  title: (appointment.tattooDescription || 'פרויקט חדש').slice(
                    0,
                    200,
                  ),
                  primaryStaffId: appointment.staffId,
                  stageChangedAt: new Date(),
                },
              })
            ).id
          : target;
      await this.writer.update(
        tx,
        appointmentId,
        { projectId: destination },
        attribution('staff', 'moved_to_project'),
      );
      return destination;
    });
    this.events.emit({ type: 'appointment.updated', appointmentId });
    return { projectId };
  }

  private async loadManaged(id: string, actor: AuthUser): Promise<Project> {
    const project = await this.prisma.project.findUnique({ where: { id } });
    if (!project) throw notFound();
    if (!canManageProject(actor, project)) throw forbidden();
    return project;
  }

  private async changed(
    project: Project,
    actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    this.events.emit({
      type: 'customer.updated',
      customerId: project.customerId,
    });
    return this.read.details(project.id, actor);
  }
}
