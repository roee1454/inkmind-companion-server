import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '../../../platform/config/env.schema.js';
import type { InboundMedia } from '../../../integrations/whatsapp/whatsapp.types.js';

export const MEDIA_RETRY_QUEUE = 'inbound-media-retry';

/** A customer's file whose download failed when the message arrived (BC-071). */
export interface MediaRetryJob {
  messageId: string;
  wamid: string;
  customerId: string;
  media: InboundMedia;
}

/**
 * The files to fetch again. Meta keeps a received file for about 30 days; 12 tries that double from 30
 * seconds span about a day and a half, so an outage of Meta, the network or our storage loses nothing.
 * A class of its own so tests replace it and never need Redis.
 */
@Injectable()
export class MediaRetryQueue implements OnModuleDestroy {
  private connection: Redis | null = null;
  private queue: Queue<MediaRetryJob> | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** BullMQ wants a dedicated connection per Queue/Worker, with `maxRetriesPerRequest: null`. */
  createConnection(): Redis {
    return new Redis(this.config.get('REDIS_URL', { infer: true }), { maxRetriesPerRequest: null });
  }

  /** One job per message, so a redelivered webhook does not fetch twice. */
  async enqueue(job: MediaRetryJob): Promise<void> {
    this.connection ??= this.createConnection();
    this.queue ??= new Queue(MEDIA_RETRY_QUEUE, { connection: this.connection });
    await this.queue.add('fetch', job, {
      jobId: `media-${job.messageId}`,
      delay: 30_000,
      attempts: 12,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 86_400, count: 1000 },
      removeOnFail: { age: 30 * 86_400 },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    this.connection?.disconnect();
  }
}
