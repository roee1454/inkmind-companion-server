import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { deriveProjectStage } from './project-stage.rules.js';

export type Tx = Prisma.TransactionClient;

/** Who moved the funnel and why, as logged in `state_transitions`. `actor` is null for no one in particular. */
export interface StageAttribution {
  actor: string | null;
  reason: string;
}

/**
 * Keeps `projects.stage` equal to what the project's milestones and appointments say
 * (ported from `pb_hooks/lib/project-stage.js`). Every method runs inside the caller's transaction,
 * so the stage and its log row commit or roll back with the change that moved it.
 */
@Injectable()
export class ProjectStageService {
  /** Losing a customer who still has a booking is a contradiction: cancel the booking first. */
  async assertCanBeLost(tx: Tx, projectId: string, now: Date): Promise<void> {
    const active = await tx.appointment.count({
      where: {
        projectId,
        startTime: { gt: now },
        status: { in: ACTIVE_APPOINTMENT_STATUSES },
      },
    });
    if (active > 0)
      throw domainError(
        409,
        'project_has_active_appointments',
        'לפרויקט יש תור עתידי פעיל. יש לבטל אותו לפני שמסמנים את הפרויקט כאבוד.',
      );
  }

  /** Re-derives each project (deduplicated, missing ones skipped) and stamps and logs a changed stage. */
  async refresh(
    tx: Tx,
    projectIds: (string | null | undefined)[],
    attribution: StageAttribution,
    now: Date = new Date(),
  ): Promise<void> {
    const unique = [...new Set(projectIds.filter((id): id is string => !!id))];
    for (const projectId of unique)
      await this.recompute(tx, projectId, attribution, now);
  }

  private async recompute(
    tx: Tx,
    projectId: string,
    attribution: StageAttribution,
    now: Date,
  ): Promise<void> {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: {
        stage: true,
        lostAt: true,
        completedAt: true,
        quoteSentAt: true,
        appointments: { select: { kind: true, status: true } },
      },
    });
    if (!project) return; // deleted in the same cascade
    const next = deriveProjectStage(project, project.appointments);
    if (next === project.stage) return;
    await tx.project.update({
      where: { id: projectId },
      data: { stage: next, stageChangedAt: now },
    });
    await tx.stateTransition.create({
      data: {
        entity: 'projects',
        entityId: projectId,
        from: project.stage,
        to: next,
        actor: attribution.actor,
        reason: attribution.reason || null,
      },
    });
  }
}
