import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '../../infra/config/env.schema.js';

export const CONVERSATION_TURN_QUEUE_NAME = 'conversation-turn';

export interface ConversationTurnJobData {
  conversationId: string;
  customerId: string;
  /** Run even though the customer's latest message was already answered (staff asked the bot to speak). */
  force?: boolean;
}

/**
 * The BullMQ queue of bot turns. A class of its own so tests replace it and never need Redis. Lifecycle
 * messages (reminders, nudges) join the same queue in P5.
 */
@Injectable()
export class ConversationTurnQueue implements OnModuleDestroy {
  private readonly logger = new Logger(ConversationTurnQueue.name);
  private connection: Redis | null = null;
  private queue: Queue<ConversationTurnJobData> | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** BullMQ wants a dedicated connection per Queue/Worker, with `maxRetriesPerRequest: null`. */
  createConnection(): Redis {
    return new Redis(this.config.get('REDIS_URL', { infer: true }), {
      maxRetriesPerRequest: null,
    });
  }

  private getQueue(): Queue<ConversationTurnJobData> {
    if (!this.queue) {
      this.connection = this.createConnection();
      this.queue = new Queue(CONVERSATION_TURN_QUEUE_NAME, {
        connection: this.connection,
      });
    }
    return this.queue;
  }

  async enqueueTurn(data: ConversationTurnJobData): Promise<void> {
    const job = await this.getQueue().add('process-turn', data, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 86_400 },
    });
    this.logger.log(
      `enqueued job=${job.id} conversation=${data.conversationId}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    this.connection?.disconnect();
  }
}
