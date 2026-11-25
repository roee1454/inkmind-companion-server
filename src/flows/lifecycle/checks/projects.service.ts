import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  canTransition,
  toConversationState,
} from '../../../domain/conversations/state/state.rules.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import type { ProjectPolicy } from '../../../domain/settings/project-policy/project-policy.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { LifecycleQueue } from '../messages/message.queue.js';
import {
  consultationFollowupMessage,
  npsRequestMessage,
  reviewRequestMessage,
} from '../messages/messages.rules.js';
import {
  FEEDBACK_MAX_AGE_DAYS,
  consultationFollowupDue,
  feedbackDue,
} from '../lifecycle.rules.js';
import {
  dispatchMessage,
  type LifecycleRunOptions,
} from '../lifecycle-run.rules.js';
import { triggerSent } from '../../../domain/projects/lifecycle-trigger.rules.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The lifecycle messages that belong to a project, not to one appointment: the feedback at the end of
 * the work and the follow-up after a consultation.
 */
@Injectable()
export class LifecycleProjectsService {
  private readonly logger = new Logger(LifecycleProjectsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly machine: ConversationStateService,
    private readonly active: ActiveAppointmentService,
    private readonly policy: ProjectPolicyService,
    private readonly settings: SettingsService,
  ) {}

  /** After the 1–10 question went out: the conversation waits for the answer, about this project. */
  async awaitFeedbackScore(
    conversationId: string,
    projectId: string,
  ): Promise<void> {
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
    });
    if (
      !canTransition(
        toConversationState(conversation.state),
        'AWAIT_NPS_SCORE',
        'system',
      )
    )
      return;
    await this.machine.transition(conversationId, 'AWAIT_NPS_SCORE', {
      actor: 'system',
      reason: 'project_feedback_requested',
      extra: { activeProjectId: projectId },
    });
  }

  /**
   * Once per project, a few hours after it is completed: the 1–10 question when the studio asks for a
   * score first (and the customer is not in the middle of another booking), the review links otherwise.
   */
  async feedback(
    now: Date,
    options: LifecycleRunOptions,
    policy?: ProjectPolicy,
  ): Promise<number> {
    const { postProjectFeedback, easyReviewLink } =
      policy ?? (await this.policy.resolved());
    const projects = await this.prisma.project.findMany({
      where: {
        stage: 'completed',
        completedAt: {
          gte: new Date(now.getTime() - FEEDBACK_MAX_AGE_DAYS * DAY_MS),
        },
      },
      include: { customer: true },
    });
    const settings = await this.settings.get();
    const studioName = settings.studioName.trim() || 'הסטודיו';
    const googleReviewLink = settings.googleReviewLink?.trim() || null;

    let count = 0;
    for (const project of projects) {
      if (
        triggerSent(project.lifecycleSent, 'feedback') ||
        !feedbackDue(project.completedAt?.toISOString() ?? null, now)
      )
        continue;
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId: project.customerId },
      });
      const askScore =
        postProjectFeedback === 'nps_then_review' &&
        (!conversation ||
          canTransition(
            toConversationState(conversation.state),
            'AWAIT_NPS_SCORE',
            'system',
          ));
      const name = project.customer.name || null;
      const message = askScore
        ? npsRequestMessage({ name, studioName })
        : reviewRequestMessage({
            name,
            studioName,
            googleReviewLink,
            easyReviewLink,
          });
      await dispatchMessage(this.queue, options, {
        customerId: project.customerId,
        triggerName: askScore ? 'nps_request' : 'review_request',
        messageBody: message.body,
        templateName: message.templateName,
        templateComponents: message.templateComponents,
        onSuccess: {
          kind: 'project_trigger',
          projectId: project.id,
          trigger: 'feedback',
          awaitScore: askScore,
        },
      });
      count++;
    }
    return count;
  }

  /** A few days after a consultation with nothing booked, one friendly follow-up. */
  async consultationFollowups(
    now: Date,
    options: LifecycleRunOptions,
    policy?: ProjectPolicy,
  ): Promise<number> {
    const { consultationFollowupDays, consultationLostAfterDays } =
      policy ?? (await this.policy.resolved());
    const projects = await this.prisma.project.findMany({
      where: { stage: 'consultation_done' },
      include: { customer: true, primaryStaff: true },
    });
    let count = 0;
    for (const project of projects) {
      if (triggerSent(project.lifecycleSent, 'consultation_followup')) continue;
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId: project.customerId },
      });
      const due = consultationFollowupDue({
        stageChangedAt: project.stageChangedAt?.toISOString() ?? null,
        followupDays: consultationFollowupDays,
        lostAfterDays: consultationLostAfterDays,
        conversationState: conversation?.state ?? null,
        hasUpcoming: await this.active.hasBooked(project.customerId, now),
        now,
      });
      if (!due) continue;
      const message = consultationFollowupMessage({
        name: project.customer.name || null,
        artistName: project.primaryStaff?.name || null,
      });
      await dispatchMessage(this.queue, options, {
        customerId: project.customerId,
        triggerName: 'consultation_followup',
        messageBody: message.body,
        templateName: message.templateName,
        templateComponents: message.templateComponents,
        onSuccess: {
          kind: 'project_trigger',
          projectId: project.id,
          trigger: 'consultation_followup',
        },
      });
      count++;
    }
    return count;
  }
}
