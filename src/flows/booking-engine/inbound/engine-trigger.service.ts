import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { BotTurnScheduler } from '../../../domain/conversations/turns/registry.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { EngineTurnRunner } from './runner.service.js';

/** The customer has stopped writing for this long: their messages are read as one (X3), as in the old bot. */
export const ENGINE_DEBOUNCE_MS = 10_000;

/**
 * Starts the new engine's turns when `Settings.botEngine` is `machines` (the old bot's trigger stands
 * down then). Outside the bot's hours the turn waits for them (X4); the wait is in memory, so a restart
 * drops it until the customer writes again.
 */
@Injectable()
export class EngineTurnTrigger implements OnModuleInit {
  private readonly logger = new Logger(EngineTurnTrigger.name);

  constructor(
    private readonly bus: EventBus,
    private readonly scheduler: BotTurnScheduler,
    private readonly settings: SettingsService,
    private readonly runner: EngineTurnRunner,
  ) {}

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
    }
  }
}
