import { Injectable, Logger } from '@nestjs/common';
import {
  toProjectPromptContext,
  type ProjectPromptContext,
} from '../prompts/project-context.rules.js';
import { PaymentsService } from '../../../domain/payments/payments.service.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { BotStudioReads } from '../reads/studio-reads.service.js';

/**
 * The project the bot turn is about, for the prompt. A turn never fails because of it: without the
 * context the bot still answers, just less informed.
 */
@Injectable()
export class ProjectPromptContextLoader {
  private readonly logger = new Logger(ProjectPromptContextLoader.name);

  constructor(
    private readonly studio: BotStudioReads,
    private readonly payments: PaymentsService,
    private readonly policy: ProjectPolicyService,
  ) {}

  async load(
    projectId: string | null,
    now: Date,
  ): Promise<ProjectPromptContext | null> {
    if (!projectId) return null;
    try {
      const [finance, project, policy] = await Promise.all([
        this.payments.finance(projectId),
        this.studio.project(projectId),
        this.policy.resolved(),
      ]);
      if (!project) throw new Error(`project ${projectId} not found`);
      return toProjectPromptContext(
        {
          title: finance.title,
          stage: project.stage,
          estimatedSessions: finance.estimatedSessions,
          quoteMin: finance.quoteMin,
          quoteMax: finance.quoteMax,
          appointments: finance.appointments,
          payments: finance.payments,
          balance: finance.balance,
          healingPeriodDays: policy.healingPeriodDays,
          touchUp: policy.touchUp,
          depositApplication: policy.depositApplication,
        },
        now,
      );
    } catch (error) {
      this.logger.error(
        `loading project ${projectId} for the prompt failed`,
        error,
      );
      return null;
    }
  }
}
