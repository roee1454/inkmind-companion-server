import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import type { Env } from '../../../platform/config/env.schema.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { InboundMediaService } from '../inbound-media.service.js';
import { MEDIA_RETRY_QUEUE, MediaRetryQueue, type MediaRetryJob } from './media-retry.queue.js';

/** Fetches again the customers' files that failed to download (BC-071). Starts with the server, except under test. */
@Injectable()
export class MediaRetryWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MediaRetryWorker.name);
  private worker: Worker | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly queue: MediaRetryQueue,
    private readonly media: InboundMediaService,
    private readonly messages: MessagesService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.worker = new Worker<MediaRetryJob>(MEDIA_RETRY_QUEUE, (job) => this.process(job), {
      connection: this.queue.createConnection(),
      concurrency: 2,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.warn(`media retry message=${job?.data.messageId} attempt=${job?.attemptsMade}: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  /** Throws while the file still cannot be fetched, so BullMQ tries again later. */
  async process(job: Pick<Job<MediaRetryJob>, 'data'>): Promise<void> {
    const { messageId, wamid, customerId, media } = job.data;
    if (await this.messages.mediaKeyOf(messageId)) return;
    const columns = await this.media.store(wamid, media);
    const message = await this.messages.setMedia(messageId, columns);
    await this.media.linkToAppointment(message, customerId);
    this.logger.log(`media of message=${messageId} fetched on retry`);
  }
}
