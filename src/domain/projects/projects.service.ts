import {
  withTriggerSent,
  type ProjectLifecycleTrigger,
} from './lifecycle-trigger.rules.js';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Prisma, Project } from '../../generated/prisma/client.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import { EventsService } from '../../platform/events/events.service.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import { canManageProject } from './project-access.rules.js';
import { ProjectReadService } from './project-read.service.js';
import type {
  MarkLostDto,
  ProjectDetailsDto,
  UpdateProjectDto,
} from './projects.dto.js';
import { ProjectStageService } from './project-stage.service.js';

interface ProjectSeed {
  customerId: string;
  staffId: string | null;
  tattooDescription: string | null;
  kind: AppointmentKind;
  priceMin: number | null;
  priceMax: number | null;
}

const positive = (value: number | null): number | null =>
  value && value > 0 ? value : null;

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

  /** Creates a project row inside the caller's transaction. */
  async create(
    tx: Tx,
    input: {
      customerId: string;
      title: string;
      primaryStaffId: string | null;
      quoteMin?: number | null;
      quoteMax?: number | null;
    },
  ): Promise<string> {
    const project = await tx.project.create({
      data: { ...input, stageChangedAt: new Date() },
    });
    return project.id;
  }

  /**
   * Every appointment belongs to a project of its customer.
   * - No project given: a new one is created (the default for a first booking).
   * - A project of another customer on create: rejected, that's a caller bug.
   * - The customer changed on update: the project follows if this was its only appointment;
   *   otherwise the appointment moves to a new project of the new customer.
   * `original` is null for a new appointment; `appointmentId` is the one being updated.
   */
  async ensureForAppointment(
    tx: Tx,
    seed: ProjectSeed & { projectId: string | null },
    original: { customerId: string; projectId: string | null } | null,
    appointmentId: string | null,
  ): Promise<string> {
    const startNew = () =>
      this.create(tx, {
        customerId: seed.customerId,
        title:
          seed.tattooDescription?.slice(0, 200) ||
          (seed.kind === 'consultation' ? 'פגישת ייעוץ' : 'קעקוע'),
        primaryStaffId: seed.staffId,
        quoteMin: positive(seed.priceMin),
        quoteMax: positive(seed.priceMax),
      });
    if (!seed.projectId) return startNew();

    const project = await tx.project.findUnique({
      where: { id: seed.projectId },
    });
    if (!project)
      throw domainError(404, 'project_not_found', 'הפרויקט לא נמצא.');

    if (project.customerId === seed.customerId) {
      const min = positive(seed.priceMin);
      const max = positive(seed.priceMax);
      if (!project.quoteMin && !project.quoteMax && (min || max))
        await tx.project.update({
          where: { id: project.id },
          data: { quoteMin: min ?? undefined, quoteMax: max ?? undefined },
        });
      return project.id;
    }

    const customerChanged =
      original !== null && original.customerId !== seed.customerId;
    const projectUnchanged = original?.projectId === seed.projectId;
    if (!customerChanged || !projectUnchanged)
      throw domainError(
        400,
        'project_customer_mismatch',
        'הפרויקט שנבחר שייך ללקוח אחר. יש לבחור את הלקוח של הפרויקט או ליצור תור ללא פרויקט.',
      );

    const siblings = await tx.appointment.count({
      where: { projectId: project.id, id: { not: appointmentId ?? undefined } },
    });
    if (siblings === 0) {
      await tx.project.update({
        where: { id: project.id },
        data: { customerId: seed.customerId },
      });
      return project.id;
    }
    return startNew();
  }

  /** A session was closed: the project completes if asked to, and learns its first price. */
  async applySessionClosed(
    tx: Tx,
    projectId: string,
    closed: {
      completesProject: boolean;
      finalPrice: number | null | undefined;
      chargeWaived: boolean;
    },
    now: Date,
  ): Promise<void> {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
    });
    const firstPrice =
      !project.quoteMin &&
      !project.quoteMax &&
      !closed.chargeWaived &&
      closed.finalPrice
        ? closed.finalPrice
        : null;
    if (!closed.completesProject && !firstPrice) return;
    await tx.project.update({
      where: { id: projectId },
      data: {
        completedAt: closed.completesProject ? now : undefined,
        ...(firstPrice ? { quoteMin: firstPrice, quoteMax: firstPrice } : {}),
      },
    });
    await this.stage.refresh(
      tx,
      [projectId],
      { actor: 'staff', reason: 'last_session_closed' },
      now,
    );
  }

  /** The customer never answered the follow-up: the project is lost, by the system. */
  async markLostForNoResponse(projectId: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: projectId },
        data: { lostAt: now, lostReason: 'no_response' },
      });
      await this.stage.refresh(
        tx,
        [projectId],
        { actor: 'system', reason: 'no_response_timeout' },
        now,
      );
    });
  }

  /** A lifecycle message went out for the project: remembered so it never goes out twice. */
  async recordLifecycleSent(
    projectId: string,
    trigger: ProjectLifecycleTrigger,
    at: Date,
  ): Promise<void> {
    const project = await this.prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { lifecycleSent: true },
    });
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        lifecycleSent: withTriggerSent(
          project.lifecycleSent,
          trigger,
          at.toISOString(),
        ) as Prisma.InputJsonValue,
      },
    });
  }

  async recordNps(projectId: string, npsScore: number): Promise<void> {
    await this.prisma.project.update({
      where: { id: projectId },
      data: { npsScore },
    });
  }

  /** The project, or 404 / 403 when the caller may not manage it. */
  async loadManaged(id: string, actor: AuthUser): Promise<Project> {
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
