import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import type { Env } from '../../../platform/config/env.schema.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { TimerScheduler } from './scheduler.service.js';
import { BOOKING_TIMER_QUEUE, BookingTimerQueue } from './timer.queue.js';
import type { TimerJob } from './timer.rules.js';

/** Fires the booking engine's timers. Starts with the server, except under test, where nothing needs Redis. */
@Injectable()
export class BookingTimerWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BookingTimerWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly queue: BookingTimerQueue,
    private readonly engine: BookingEngineService,
    private readonly teller: CustomerTeller,
    private readonly bus: EventBus,
    private readonly scheduler: TimerScheduler,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.scheduler.setConfirmed().catch((error: unknown) => this.logger.error('timers of confirmed appointments not set', error));
    this.worker = new Worker<TimerJob>(BOOKING_TIMER_QUEUE, (job) => this.process(job), {
      connection: this.queue.createConnection(),
      concurrency: 2,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.error(`failed timer job=${job?.id} attempt=${job?.attemptsMade}: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  async process(job: Pick<Job<TimerJob>, 'data'>): Promise<void> {
    const outcome = await this.engine.fire(job.data, new Date(), async (steps) => {
      await this.teller.tell(steps, 'timer');
      // B-60: a pause is over: the bot answers what the customer wrote meanwhile (as on "back to the bot").
      const ended = steps.find((s) => s.entity === 'conversations' && s.event === 'pause_ended' && s.to === 'bot');
      if (ended) await this.bus.publish('bot.turn-requested', { conversationId: ended.id });
    });
    this.logger.log(`timer ${job.data.entity}:${job.data.id} ${job.data.event}: ${outcome}`);
  }
}
