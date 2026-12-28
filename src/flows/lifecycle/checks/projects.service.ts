import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import type { ProjectPolicy } from '../../../domain/settings/project-policy/project-policy.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { LifecycleQueue } from '../messages/message.queue.js';
import { consultationFollowupMessage } from '../messages/messages.rules.js';
import { consultationFollowupDue } from '../lifecycle.rules.js';
import {
  dispatchMessage,
  type LifecycleRunOptions,
} from '../lifecycle-run.rules.js';
import { triggerSent } from '../../../domain/projects/lifecycle-trigger.rules.js';

/**
 * The follow-up after a consultation with nothing booked. The review request at the end of the work is the
 * engine's (A23, BC-043).
 */
@Injectable()
export class LifecycleProjectsService {
  private readonly logger = new Logger(LifecycleProjectsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: LifecycleQueue,
    private readonly active: ActiveAppointmentService,
    private readonly policy: ProjectPolicyService,
  ) {}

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
      include: { customer: { include: { conversation: { select: { language: true } } } }, primaryStaff: true },
    });
    let count = 0;
    for (const project of projects) {
      if (triggerSent(project.lifecycleSent, 'consultation_followup')) continue;
      // A customer already talking to the bot about a booking is not followed up on top of it.
      const talking = await this.prisma.bookingRequest.count({ where: { customerId: project.customerId, state: { notIn: ['approved', 'cancelled', 'abandoned'] } } });
      const due = consultationFollowupDue({
        stageChangedAt: project.stageChangedAt?.toISOString() ?? null,
        followupDays: consultationFollowupDays,
        lostAfterDays: consultationLostAfterDays,
        midBooking: talking > 0,
        hasUpcoming: await this.active.hasBooked(project.customerId, now),
        now,
      });
      if (!due) continue;
      const message = consultationFollowupMessage({
        name: project.customer.name || null,
        artistName: project.primaryStaff?.name || null,
        language: project.customer.conversation?.language ?? 'he',
      });
      await dispatchMessage(this.queue, options, {
        customerId: project.customerId,
        triggerName: 'consultation_followup',
        messageBody: message.body,
        templateName: message.templateName,
        templateComponents: message.templateComponents,
        language: message.language,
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
