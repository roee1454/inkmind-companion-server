import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import { conversationLock } from '../../platform/common/concurrency/keyed-lock.js';
import type { Env } from '../../platform/config/env.schema.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { withTriggerSent } from './triggers.js';
import { LifecycleMessageDispatcher } from './lifecycle-message.dispatcher.js';
import {
  LIFECYCLE_MESSAGE_QUEUE,
  LIFECYCLE_TICK_QUEUE,
  LifecycleQueue,
  type LifecycleMessageJob,
} from './lifecycle-message.queue.js';
import { LifecycleProjectsService } from './lifecycle-projects.service.js';
import { LifecycleService } from './lifecycle.service.js';

/** The tick runs every quarter of an hour; the first one a few seconds after start. */
export const LIFECYCLE_TICK_EVERY_MS = 15 * 60 * 1000;

/**
 * Sends the queued lifecycle messages, and runs the repeating tick. Starts with the server, except
 * under test (`NODE_ENV=test`), where nothing needs Redis.
 */
@Injectable()
export class LifecycleWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(LifecycleWorker.name);
  private workers: Worker[] = [];

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly queue: LifecycleQueue,
    private readonly prisma: PrismaService,
    private readonly dispatcher: LifecycleMessageDispatcher,
    private readonly projects: LifecycleProjectsService,
    private readonly lifecycle: LifecycleService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    const messages = new Worker<LifecycleMessageJob>(
      LIFECYCLE_MESSAGE_QUEUE,
      (job) => this.process(job),
      { connection: this.queue.createConnection(), concurrency: 3 },
    );
    const ticks = new Worker(
      LIFECYCLE_TICK_QUEUE,
      async () => {
        const result = await this.lifecycle.tick();
        if (result.total > 0)
          this.logger.log(
            `tick applied ${result.total} actions: ${JSON.stringify({ ...result, plan: undefined })}`,
          );
      },
      { connection: this.queue.createConnection(), concurrency: 1 },
    );
    for (const w of [messages, ticks])
      w.on('failed', (job, error) =>
        this.logger.error(
          `failed ${w.name} job=${job?.id} attempt=${job?.attemptsMade}: ${error.message}`,
        ),
      );
    this.workers = [messages, ticks];
    await this.queue.scheduleTick(LIFECYCLE_TICK_EVERY_MS);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.close()));
  }

  /**
   * Sends one message under the customer's conversation lock (a reminder never races a bot turn) and
   * only then marks the trigger sent. Throws when the send fails so BullMQ retries; a job that fails
   * every attempt leaves the trigger unmarked and the next tick picks it up. Public for the tests.
   */
  async process(job: Pick<Job<LifecycleMessageJob>, 'data'>): Promise<void> {
    const { customerId, onSuccess, ...params } = job.data;
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) return;
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId },
    });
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
          const apt = await this.prisma.appointment.findUniqueOrThrow({
            where: { id: onSuccess.appointmentId },
            select: { lifecycleSent: true },
          });
          await this.prisma.appointment.update({
            where: { id: onSuccess.appointmentId },
            data: {
              lifecycleSent: withTriggerSent(
                apt.lifecycleSent,
                onSuccess.trigger,
                now.toISOString(),
              ) as never,
            },
          });
        } else if (onSuccess.kind === 'project_trigger') {
          await this.projects.markTriggerSent(
            onSuccess.projectId,
            onSuccess.trigger,
            now,
          );
          if (onSuccess.awaitScore && conversation)
            await this.projects.awaitFeedbackScore(
              conversation.id,
              onSuccess.projectId,
            );
        } else {
          const conv = await this.prisma.conversation.findUniqueOrThrow({
            where: { id: onSuccess.conversationId },
          });
          await this.prisma.conversation.update({
            where: { id: conv.id },
            data: {
              tattooInfo: {
                ...(conv.tattooInfo as object | null),
                stalledNudgeSent: true,
                stalledNudgeAt: now.toISOString(),
              },
            },
          });
        }
      },
    );
  }
}
