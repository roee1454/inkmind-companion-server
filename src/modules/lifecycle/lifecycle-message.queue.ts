import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '../../platform/config/env.schema.js';
import type { TemplateComponent } from '../../integrations/whatsapp/whatsapp.client.js';
import type { LifecycleTrigger, ProjectLifecycleTrigger } from './triggers.js';

export const LIFECYCLE_MESSAGE_QUEUE = 'lifecycle-message';
export const LIFECYCLE_TICK_QUEUE = 'lifecycle-tick';

/**
 * What the worker does once the message went out: the bookkeeping that stops it going out twice. A
 * job that fails every retry leaves it untouched, so the next tick's own time window can pick it up.
 */
export type LifecycleOnSuccess =
  | {
      kind: 'appointment_trigger';
      appointmentId: string;
      trigger: LifecycleTrigger;
    }
  | { kind: 'stalled_nudge'; conversationId: string }
  /** `awaitScore`: the message asked for a 1–10 score, so the conversation waits for the answer. */
  | {
      kind: 'project_trigger';
      projectId: string;
      trigger: ProjectLifecycleTrigger;
      awaitScore?: boolean;
    };

export interface LifecycleMessageJob {
  customerId: string;
  messageBody: string;
  triggerName: string;
  templateName?: string;
  templateComponents?: TemplateComponent[];
  onSuccess: LifecycleOnSuccess;
}

/** One job per (trigger, target), so two ticks that overlap never send twice. */
export function lifecycleJobId(job: LifecycleMessageJob): string {
  const s = job.onSuccess;
  const target =
    s.kind === 'appointment_trigger'
      ? s.appointmentId
      : s.kind === 'project_trigger'
        ? s.projectId
        : s.conversationId;
  return `lifecycle-${job.triggerName}-${target}`;
}

/** The BullMQ queues of the lifecycle. A class of its own so tests replace it and never need Redis. */
@Injectable()
export class LifecycleQueue implements OnModuleDestroy {
  private readonly logger = new Logger(LifecycleQueue.name);
  private connection: Redis | null = null;
  private messages: Queue<LifecycleMessageJob> | null = null;
  private ticks: Queue | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** BullMQ wants a dedicated connection per Queue/Worker, with `maxRetriesPerRequest: null`. */
  createConnection(): Redis {
    return new Redis(this.config.get('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: null,
    });
  }

  private shared(): Redis {
    return (this.connection ??= this.createConnection());
  }

  private messageQueue(): Queue<LifecycleMessageJob> {
    return (this.messages ??= new Queue(LIFECYCLE_MESSAGE_QUEUE, {
      connection: this.shared(),
    }));
  }

  async enqueueMessage(job: LifecycleMessageJob): Promise<void> {
    await this.messageQueue().add('lifecycle-message', job, {
      jobId: lifecycleJobId(job),
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 86_400 },
    });
    this.logger.log(
      `enqueued ${job.triggerName} for customer=${job.customerId}`,
    );
  }

  /** The tick runs every `everyMs`; one scheduler per name, so a restart does not add another. */
  async scheduleTick(everyMs: number): Promise<void> {
    this.ticks ??= new Queue(LIFECYCLE_TICK_QUEUE, {
      connection: this.shared(),
    });
    await this.ticks.upsertJobScheduler(
      'lifecycle-tick',
      { every: everyMs },
      { name: 'tick', opts: { removeOnComplete: 20, removeOnFail: 50 } },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.messages?.close();
    await this.ticks?.close();
    this.connection?.disconnect();
  }
}
