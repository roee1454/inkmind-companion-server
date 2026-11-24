import { Injectable } from '@nestjs/common';
import { conversationLock } from '../../platform/common/concurrency/keyed-lock.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { ProjectsService } from '../../domain/projects/projects.service.js';
import { LifecycleMessageDispatcher } from './lifecycle-message-dispatcher.service.js';
import type { LifecycleMessageJob } from './lifecycle-job.rules.js';
import { LifecycleProjectsService } from './lifecycle-projects.service.js';

/** Sends one queued lifecycle message and records that it went out. */
@Injectable()
export class LifecycleDeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: LifecycleMessageDispatcher,
    private readonly appointments: AppointmentsService,
    private readonly conversations: ConversationsService,
    private readonly projects: ProjectsService,
    private readonly lifecycleProjects: LifecycleProjectsService,
  ) {}

  /**
   * Sends one message under the customer's conversation lock (a reminder never races a bot turn) and
   * only then marks the trigger sent. Throws when the send fails so BullMQ retries; a job that fails
   * every attempt leaves the trigger unmarked and the next tick picks it up.
   */
  async deliver(
    job: Pick<{ data: LifecycleMessageJob }, 'data'>,
  ): Promise<void> {
    const { customerId, onSuccess, ...params } = job.data;
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) return;
    const conversation = await this.conversations.findByCustomer(customerId);
    await conversationLock.runExclusive(
      conversation?.id ?? `customer:${customerId}`,
      async () => {
        const ok = await this.dispatcher.dispatch({ customer, ...params });
        if (!ok)
          throw new Error(
            `lifecycle message ${params.triggerName} to customer=${customerId} was not sent`,
          );
        const now = new Date();
        if (onSuccess.kind === 'appointment_trigger') {
          await this.appointments.recordLifecycleSent(
            onSuccess.appointmentId,
            onSuccess.trigger,
            now,
          );
        } else if (onSuccess.kind === 'project_trigger') {
          await this.projects.recordLifecycleSent(
            onSuccess.projectId,
            onSuccess.trigger,
            now,
          );
          if (onSuccess.awaitScore && conversation)
            await this.lifecycleProjects.awaitFeedbackScore(
              conversation.id,
              onSuccess.projectId,
            );
        } else {
          await this.conversations.markStalledNudgeSent(
            onSuccess.conversationId,
            now,
          );
        }
      },
    );
  }
}
