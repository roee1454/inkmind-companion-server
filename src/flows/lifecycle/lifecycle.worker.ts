import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import type { Env } from '../../platform/config/env.schema.js';
import { LifecycleDeliveryService } from './messages/delivery.service.js';
import { type LifecycleMessageJob } from './messages/job.rules.js';
import {
  LIFECYCLE_MESSAGE_QUEUE,
  LIFECYCLE_TICK_QUEUE,
  LifecycleQueue,
} from './messages/message.queue.js';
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
    private readonly delivery: LifecycleDeliveryService,
    private readonly lifecycle: LifecycleService,
  ) {}

  onApplicationBootstrap(): void {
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
    // Not awaited: with Redis unreachable the call waits forever, and the API would never start listening
    // (dev, 2026-12-14). The tick is scheduled once Redis answers.
    this.queue
      .scheduleTick(LIFECYCLE_TICK_EVERY_MS)
      .catch((error: unknown) => this.logger.error(`lifecycle tick not scheduled: ${String(error)}`));
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.close()));
  }

  /** Sends one queued message and marks its trigger sent (see `LifecycleDeliveryService`). Public for the tests. */
  process(job: Pick<Job<LifecycleMessageJob>, 'data'>): Promise<void> {
    return this.delivery.deliver(job);
  }
}
