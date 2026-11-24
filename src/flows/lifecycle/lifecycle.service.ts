import { Injectable, Logger } from '@nestjs/common';
import { ConversationReconciler } from '../../domain/conversations/conversation-reconciler.service.js';
import { ProjectPolicyService } from '../../domain/settings/project-policy/project-policy.service.js';
import { LifecycleAppointmentsService } from './lifecycle-appointments.service.js';
import {
  effect,
  type LifecyclePlannedAction,
  type LifecycleRunOptions,
} from './lifecycle-run.rules.js';
import { LifecycleCleanupService } from './lifecycle-cleanup.service.js';
import { LifecycleProjectsService } from './lifecycle-projects.service.js';
import { LifecycleRemindersService } from './lifecycle-reminders.service.js';

export interface LifecycleTickResult {
  reminders3d: number;
  reminders1d: number;
  healingChecks: number;
  stalledNudges: number;
  projectFeedback: number;
  consultationFollowups: number;
  projectsLost: number;
  pastCompleted: number;
  stalePendingCancelled: number;
  staffDigest: number;
  reconciled: number;
  total: number;
  /** Present when the caller asked for the plan (always for dry runs). */
  plan?: LifecyclePlannedAction[];
}

/**
 * The scheduled housekeeping of the studio: reminders, follow-ups, clean-ups, and the correction of
 * conversations that contradict the calendar. Every processor is idempotent (a message is marked sent
 * only once it went out) and takes "now", so any moment can be simulated with a dry run.
 */
@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);

  constructor(
    private readonly appointments: LifecycleAppointmentsService,
    private readonly projects: LifecycleProjectsService,
    private readonly reminders: LifecycleRemindersService,
    private readonly cleanup: LifecycleCleanupService,
    private readonly reconciler: ConversationReconciler,
    private readonly policy: ProjectPolicyService,
  ) {}

  /**
   * Reconciles conversation states with the facts. Runs after the other processors, so it sees what
   * they did and never races them for the same conversation; in a dry run, where they did not act, it
   * skips the conversations they already plan to move.
   */
  async drift(now: Date, options: LifecycleRunOptions): Promise<number> {
    const planned = new Set(
      (options.plan ?? []).flatMap((a) =>
        a.kind === 'transition_conversation' ? [a.conversationId] : [],
      ),
    );
    const actions = (
      await this.reconciler.plan(now).catch((error: unknown) => {
        this.logger.error(`reconciliation failed: ${String(error)}`);
        return [];
      })
    ).filter((a) => !planned.has(a.conversationId));
    for (const action of actions)
      await effect(
        options,
        {
          kind: 'reconcile_conversation',
          conversationId: action.conversationId,
          from: action.from,
          to: action.to,
          reason: action.reason,
        },
        () => this.reconciler.apply(action),
      ).catch((error: unknown) =>
        this.logger.error(
          `reconciling ${action.conversationId} failed: ${String(error)}`,
        ),
      );
    return actions.length;
  }

  /**
   * One tick. The message counts are messages *queued* this tick (the worker sends them and marks them
   * sent on success), not confirmed sends; the rest change records and apply here.
   */
  async tick(
    now: Date = new Date(),
    options: LifecycleRunOptions = {},
  ): Promise<LifecycleTickResult> {
    const run: LifecycleRunOptions = {
      ...options,
      plan: options.plan ?? (options.dryRun ? [] : undefined),
    };
    const policy = await this.policy.resolved();
    const [
      reminders3d,
      reminders1d,
      healingChecks,
      stalledNudges,
      projectFeedback,
      consultationFollowups,
      projectsLost,
      pastCompleted,
      stalePendingCancelled,
      staffDigest,
    ] = await Promise.all([
      this.reminders.reminders3Days(now, run),
      this.reminders.reminders1Day(now, run),
      this.reminders.healingFollowUp(now, run, policy.healingPeriodDays),
      this.appointments.stalledConversations(now, run),
      this.projects.feedback(now, run, policy),
      this.projects.consultationFollowups(now, run, policy),
      this.cleanup.stalledProjects(now, run, policy),
      this.appointments.pastConfirmed(now, run),
      this.appointments.stalePending(now, run),
      this.cleanup.staffDigest(now, run),
    ]);
    const reconciled = await this.drift(now, run);
    const counts = {
      reminders3d,
      reminders1d,
      healingChecks,
      stalledNudges,
      projectFeedback,
      consultationFollowups,
      projectsLost,
      pastCompleted,
      stalePendingCancelled,
      staffDigest,
      reconciled,
    };
    return {
      ...counts,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
      plan: run.plan,
    };
  }
}
