import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../platform/config/env.schema.js';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { EngineTurnRunner } from './runner.service.js';

/** The customer has stopped writing for this long: their messages are read as one (X3), as in the old bot. */
export const ENGINE_DEBOUNCE_MS = 10_000;
/** After boot, unanswered messages are picked up once the app is serving. */
const BOOT_SWEEP_MS = 15_000;

/**
 * Starts the new engine's turns when `Settings.botEngine` is `machines` (the old bot's trigger stands
 * down then). Outside the bot's hours the turn waits for them (X4). The wait is in memory: after a
 * restart, recent customer messages with no turn are answered (live test 2026-12-14, root cause 3).
 */
@Injectable()
export class EngineTurnTrigger implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(EngineTurnTrigger.name);

  constructor(
    private readonly bus: EventBus,
    private readonly scheduler: BotTurnScheduler,
    private readonly settings: SettingsService,
    private readonly runner: EngineTurnRunner,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    setTimeout(() => void this.sweep(), BOOT_SWEEP_MS).unref();
  }

  /** Answers, one by one, what the customer wrote while the server was down or restarting. */
  async sweep(): Promise<void> {
    try {
      if ((await this.settings.get()).botEngine !== 'machines') return;
      const ids = await this.runner.unanswered();
      if (ids.length) this.logger.log(`answering ${ids.length} conversation(s) left unanswered by a restart`);
      for (const id of ids) await this.runNow(id);
    } catch (error) {
      this.logger.error('boot sweep failed', error);
    }
  }

  onModuleInit(): void {
    this.bus.on('message.received', (message) => this.onMessage(message.conversationId));
    // C4, C5: given back to the bot, it answers what the customer left unanswered, else stays silent.
    this.bus.on('bot.turn-requested', async ({ conversationId }) => {
      if ((await this.settings.get()).botEngine === 'machines') await this.runNow(conversationId);
    });
  }

  private async onMessage(conversationId: string): Promise<void> {
    const { botEngine } = await this.settings.get();
    if (botEngine !== 'machines') return;
    this.scheduler.schedule(conversationId, ENGINE_DEBOUNCE_MS, () => void this.runNow(conversationId));
  }

  async runNow(conversationId: string): Promise<void> {
    try {
      const outcome = await conversationLock.runExclusive(conversationId, () => this.runner.run(conversationId));
      if (!outcome.ran && outcome.reason === 'outside_hours')
        this.scheduler.schedule(conversationId, outcome.at.getTime() - Date.now(), () => void this.runNow(conversationId));
    } catch (error) {
      this.logger.error(`engine turn failed conv=${conversationId}`, error);
      await this.runner.fail(conversationId);
    }
  }
}
