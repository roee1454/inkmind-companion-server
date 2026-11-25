import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, type Job } from 'bullmq';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { WhatsAppErrorLog } from '../../../domain/whatsapp/whatsapp-error-log.service.js';
import { BotTranscription } from './transcription.service.js';
import { BotTurnService } from '../turn/turn.service.js';
import {
  CONVERSATION_TURN_QUEUE_NAME,
  ConversationTurnQueue,
  type ConversationTurnJobData,
} from './turn.queue.js';

/**
 * Runs queued bot turns, five at a time and one per conversation. Starts with the server, except under
 * test (`NODE_ENV=test`), where nothing needs Redis.
 */
@Injectable()
export class BotTurnWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BotTurnWorker.name);
  private worker: Worker<ConversationTurnJobData> | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly queue: ConversationTurnQueue,
    private readonly conversations: ConversationsService,
    private readonly turns: BotTurnService,
    private readonly transcription: BotTranscription,
    private readonly errors: WhatsAppErrorLog,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.worker = new Worker(
      CONVERSATION_TURN_QUEUE_NAME,
      (job) => this.process(job),
      { connection: this.queue.createConnection(), concurrency: 5 },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.error(
        `failed job=${job?.id} conversation=${job?.data.conversationId} attempt=${job?.attemptsMade}: ${error.message}`,
      );
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        void this.errors.log(
          'conversation_turn_queue',
          `conversation=${job.data.conversationId}: ${error.message}`,
        );
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  /** Public so the e2e tests can run a job without Redis. */
  async process(
    job: Pick<Job<ConversationTurnJobData>, 'data'>,
  ): Promise<void> {
    const { conversationId, customerId } = job.data;
    try {
      await conversationLock.runExclusive(conversationId, async () => {
        await this.transcription.transcribePending(conversationId);
        await this.turns.run(conversationId, customerId);
      });
    } finally {
      await this.conversations
        .setBotTurnPhase(conversationId, null)
        .catch(() => null);
    }
  }
}
