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
import { SpeechToText } from '../../integrations/audio/groq-whisper.service.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import { WhatsAppErrorLog } from '../../domain/whatsapp/whatsapp-error-log.service.js';
import { BotTurnRunner } from './bot-turn-runner.js';
import {
  CONVERSATION_TURN_QUEUE_NAME,
  ConversationTurnQueue,
  type ConversationTurnJobData,
} from './conversation-turn.queue.js';

/**
 * Runs queued bot turns, five at a time and one per conversation. Starts with the server, except under
 * test (`NODE_ENV=test`), where nothing needs Redis.
 */
@Injectable()
export class ConversationTurnWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ConversationTurnWorker.name);
  private worker: Worker<ConversationTurnJobData> | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly queue: ConversationTurnQueue,
    private readonly prisma: PrismaService,
    private readonly runner: BotTurnRunner,
    private readonly speech: SpeechToText,
    private readonly storage: ObjectStorage,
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
        await this.transcribePendingAudio(conversationId);
        await this.runner.run(conversationId, customerId);
      });
    } finally {
      await this.prisma.conversation
        .update({
          where: { id: conversationId },
          data: { botTurnPhase: null },
        })
        .catch(() => null);
    }
  }

  /**
   * Transcribes this conversation's voice notes that have no text yet (done here and not in the
   * webhook, so Meta gets its answer fast). A failure never fails the job: the message keeps its empty
   * body and the engine falls back to a generic label for it.
   */
  private async transcribePendingAudio(conversationId: string): Promise<void> {
    const pending = await this.prisma.message.findMany({
      where: {
        conversationId,
        type: 'audio',
        body: '',
        mediaKey: { not: null },
      },
      orderBy: { timestamp: 'asc' },
    });
    for (const message of pending) {
      try {
        const url = await this.storage.signedUrl(
          message.mediaKey as string,
          300,
        );
        const res = await fetch(url);
        if (!res.ok) throw new Error(`media fetch failed: HTTP ${res.status}`);
        const transcript = await this.speech.transcribe(
          await res.blob(),
          message.mediaKey as string,
        );
        if (transcript) {
          await this.prisma.message.update({
            where: { id: message.id },
            data: { body: transcript },
          });
        }
      } catch (error) {
        this.logger.error(`transcribe failed message=${message.id}`, error);
      }
    }
  }
}
