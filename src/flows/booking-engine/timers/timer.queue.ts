import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '../../../platform/config/env.schema.js';
import { timerJobId, type TimerJob } from './timer.rules.js';

export const BOOKING_TIMER_QUEUE = 'booking-timer';

/** The delayed jobs of the booking engine. A class of its own so tests replace it and never need Redis. */
@Injectable()
export class BookingTimerQueue implements OnModuleDestroy {
  private connection: Redis | null = null;
  private queue: Queue<TimerJob> | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** BullMQ wants a dedicated connection per Queue/Worker, with `maxRetriesPerRequest: null`. */
  createConnection(): Redis {
    return new Redis(this.config.get('REDIS_URL', { infer: true }), { maxRetriesPerRequest: null });
  }

  /** The job id is derived from the job, so scheduling the same timer twice keeps one. */
  async schedule(job: TimerJob): Promise<void> {
    this.connection ??= this.createConnection();
    this.queue ??= new Queue(BOOKING_TIMER_QUEUE, { connection: this.connection });
    await this.queue.add(job.event, job, {
      jobId: timerJobId(job),
      delay: Math.max(0, new Date(job.at).getTime() - Date.now()),
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 86_400, count: 5000 },
      removeOnFail: { age: 7 * 86_400 },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    this.connection?.disconnect();
  }
}
