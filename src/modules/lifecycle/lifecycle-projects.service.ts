import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable, Logger } from '@nestjs/common';
import type { ConversationState } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { kindOf } from '../appointments/appointment.mapper.js';
import {
  canTransition,
  toConversationState,
} from '../conversation-state/conversation-state.rules.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ProjectStageService } from '../projects/project-stage.service.js';
import type { ProjectPolicy } from '../settings/project-policy/project-policy.rules.js';
import { ProjectPolicyService } from '../settings/project-policy/project-policy.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  LifecycleQueue,
  type LifecycleMessageJob,
} from './lifecycle-message.queue.js';
import {
  consultationFollowupMessage,
  npsRequestMessage,
  reviewRequestMessage,
} from './lifecycle-messages.js';
import {
  FEEDBACK_MAX_AGE_DAYS,
  consultationFollowupDue,
  feedbackDue,
  staffDigestDue,
  staleProjectLost,
} from './lifecycle-rules.js';
import { effect, type LifecycleRunOptions } from './lifecycle-run.js';
import {
  triggerSent,
  withTriggerSent,
  type ProjectLifecycleTrigger,
} from './triggers.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const STAFF_DIGEST_TITLE = 'סשנים שממתינים לסגירה';

/** Conversation states a lost project closes: the bot was booking it. */
const CLOSES_WITH_PROJECT: ConversationState[] = [
  'NEW',
  'WANTS_TO_BOOK',
  'COLLECTING_INFO',
  'AWAIT_PRICE_OFFER',
  'AWAIT_HEALTH_NOTICE',
  'AWAIT_PAYMENT',
  'AWAIT_FINAL_CONFIRMATION',
  'AWAITING_APPOINTMENT',
];

/**
 * The lifecycle steps that belong to a project, not to one appointment: the feedback at the end of
 * the work, the follow-up after a consultation, a project that stopped moving, and the staff's daily
 * list of sessions still waiting to be closed.
 */
@Injectable()
export class LifecycleProjectsService {
  private readonly logger = new Logger(LifecycleProjectsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly machine: ConversationStateService,
    private readonly stage: ProjectStageService,
    private readonly policy: ProjectPolicyService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  private dispatch(options: LifecycleRunOptions, job: LifecycleMessageJob) {
    return effect(
      options,
      {
        kind: 'message',
        trigger: job.triggerName,
        customerId: job.customerId,
        body: job.messageBody,
        target: job.onSuccess,
      },
      () => this.queue.enqueueMessage(job),
    );
  }

  /** A pending or confirmed appointment starting after `from` (any, when omitted). */
  private async hasBooked(customerId: string, from?: Date): Promise<boolean> {
    return (
      (await this.prisma.appointment.count({
        where: {
          customerId,
          status: { in: ACTIVE_APPOINTMENT_STATUSES },
          ...(from ? { startTime: { gt: from } } : {}),
        },
      })) > 0
    );
  }

  async markTriggerSent(
    projectId: string,
    trigger: ProjectLifecycleTrigger,
    now: Date,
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
          now.toISOString(),
        ) as never,
      },
    });
  }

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
      await this.dispatch(options, {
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
        hasUpcoming: await this.hasBooked(project.customerId, now),
        now,
      });
      if (!due) continue;
      const message = consultationFollowupMessage({
        name: project.customer.name || null,
        artistName: project.primaryStaff?.name || null,
      });
      await this.dispatch(options, {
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

  /**
   * A project that stopped moving is lost for lack of response, so the funnel knows why customers did
   * not go on, and the conversation that was booking it closes.
   */
  async stalledProjects(
    now: Date,
    options: LifecycleRunOptions,
    policy?: ProjectPolicy,
  ): Promise<number> {
    const { inquiryLostAfterDays, consultationLostAfterDays } =
      policy ?? (await this.policy.resolved());
    const projects = await this.prisma.project.findMany({
      where: {
        stage: { in: ['inquiry', 'quoted', 'consultation_done'] },
        lostAt: null,
      },
    });
    let count = 0;
    for (const project of projects) {
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId: project.customerId },
      });
      const watching = await this.prisma.waitlistEntry.count({
        where: { customerId: project.customerId, status: 'watching' },
      });
      const lost = staleProjectLost({
        stage: project.stage,
        stageChangedAt: project.stageChangedAt?.toISOString() ?? null,
        lastMessageAt: conversation?.lastMessageAt?.toISOString() ?? null,
        inquiryLostAfterDays,
        consultationLostAfterDays,
        // A lost project cannot keep appointments, so any booking counts.
        hasUpcoming: await this.hasBooked(project.customerId),
        onWaitlist: conversation?.state === 'WAITLIST' || watching > 0,
        now,
      });
      if (!lost) continue;

      await effect(
        options,
        {
          kind: 'mark_project_lost',
          projectId: project.id,
          reason: 'no_response',
        },
        () =>
          this.prisma
            .$transaction(async (tx) => {
              await tx.project.update({
                where: { id: project.id },
                data: { lostAt: now, lostReason: 'no_response' },
              });
              await this.stage.refresh(
                tx,
                [project.id],
                { actor: 'system', reason: 'no_response_timeout' },
                now,
              );
            })
            .catch((e: unknown) =>
              this.logger.error(
                `marking project ${project.id} lost failed: ${String(e)}`,
              ),
            ),
      );
      count++;

      if (
        conversation &&
        conversation.activeProjectId === project.id &&
        CLOSES_WITH_PROJECT.includes(conversation.state)
      ) {
        const reason = 'project_lost_no_response';
        await effect(
          options,
          {
            kind: 'transition_conversation',
            conversationId: conversation.id,
            to: 'COMPLETED',
            reason,
          },
          () =>
            this.machine
              .transition(conversation.id, 'COMPLETED', {
                actor: 'system',
                reason,
                extra: { status: 'closed' },
              })
              .catch(() => null),
        );
      }
    }
    return count;
  }

  /**
   * Once a day, one notification with every session still waiting to be closed a day after it
   * started, so income is not lost because someone forgot.
   */
  async staffDigest(now: Date, options: LifecycleRunOptions): Promise<number> {
    const last = await this.prisma.notification.findFirst({
      where: { title: STAFF_DIGEST_TITLE },
      orderBy: { createdAt: 'desc' },
    });
    const { timezone } = await this.settings.get();
    if (!staffDigestDue(now, last?.createdAt.toISOString() ?? null, timezone))
      return 0;

    const unclosed = (
      await this.prisma.appointment.findMany({
        where: {
          status: 'confirmed',
          startTime: { lte: new Date(now.getTime() - DAY_MS) },
        },
        orderBy: { startTime: 'asc' },
        include: { customer: true },
      })
    ).filter((a) => kindOf(a) !== 'consultation');
    if (unclosed.length === 0) return 0;

    const lines = unclosed
      .slice(0, 10)
      .map(
        (a) =>
          `• ${a.customer.name || 'לקוח'} (${a.startTime.toLocaleDateString('he-IL', { timeZone: timezone })})`,
      );
    const more = unclosed.length > 10 ? `\nועוד ${unclosed.length - 10}.` : '';
    await effect(
      options,
      { kind: 'staff_digest', count: unclosed.length },
      () =>
        this.notifications.create({
          title: STAFF_DIGEST_TITLE,
          message: `${unclosed.length} סשנים הסתיימו ועדיין לא נסגרו עם מחיר סופי:\n${lines.join('\n')}${more}`,
          type: 'warning',
          link: '/calendar',
        }),
    );
    return 1;
  }
}
