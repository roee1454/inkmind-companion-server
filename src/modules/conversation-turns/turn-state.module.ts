import { Module } from '@nestjs/common';
import { BotTurnScheduler } from './bot-turn.scheduler.js';

/**
 * The in-memory debounce timers of pending bot turns. Its own module so the webhook, the queue and the
 * bot all share one instance (two instances would never see each other's timers).
 */
@Module({ providers: [BotTurnScheduler], exports: [BotTurnScheduler] })
export class TurnStateModule {}
