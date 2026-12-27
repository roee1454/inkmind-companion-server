import { Injectable, Logger } from '@nestjs/common';
import { ProjectPolicyService } from '../../domain/settings/project-policy/project-policy.service.js';
import { WordingReview } from '../../domain/whatsapp/templates/review.service.js';
import type { LifecyclePlannedAction, LifecycleRunOptions } from './lifecycle-run.rules.js';
import { LifecycleCleanupService } from './checks/cleanup.service.js';
import { LifecycleProjectsService } from './checks/projects.service.js';

export interface LifecycleTickResult {
  consultationFollowups: number;
  projectsLost: number;
  staffDigest: number;
  total: number;
  /** Present when the caller asked for the plan (always for dry runs). */
  plan?: LifecyclePlannedAction[];
}

/**
 * The studio's scheduled housekeeping that is not the bot's: the follow-up after a consultation, projects
 * lost for lack of response, and the staff digest of sessions to close. Reminders, nudges, holds, reviews and
 * next sessions are the engine's own timers (BC-043). Every processor is idempotent and takes "now", so any
 * moment can be simulated with a dry run. A real tick also asks Meta about template wordings that wait for its
 * answer (BC-101), in case the webhook that brings the answer was lost.
 */
@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);

  constructor(
    private readonly projects: LifecycleProjectsService,
    private readonly cleanup: LifecycleCleanupService,
    private readonly policy: ProjectPolicyService,
    private readonly wordings: WordingReview,
  ) {}

  /**
   * One tick. The message counts are messages *queued* this tick (the worker sends them and marks them
   * sent on success), not confirmed sends; the rest change records and apply here.
   */
  async tick(now: Date = new Date(), options: LifecycleRunOptions = {}): Promise<LifecycleTickResult> {
    const run: LifecycleRunOptions = { ...options, plan: options.plan ?? (options.dryRun ? [] : undefined) };
    const policy = await this.policy.resolved();
    const [consultationFollowups, projectsLost, staffDigest] = await Promise.all([
      this.projects.consultationFollowups(now, run, policy),
      this.cleanup.stalledProjects(now, run, policy),
      this.cleanup.staffDigest(now, run),
    ]);
    if (!run.dryRun)
      await this.wordings.checkWaiting().catch((error: unknown) => this.logger.warn(`template wordings not checked: ${String(error)}`));
    const counts = { consultationFollowups, projectsLost, staffDigest };
    return { ...counts, total: consultationFollowups + projectsLost + staffDigest, plan: run.plan };
  }
}
