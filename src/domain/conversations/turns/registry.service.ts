import { Injectable } from '@nestjs/common';
import { DebounceScheduler } from '../../../platform/common/concurrency/debounce-scheduler.js';

/** One pending bot turn per conversation: every new inbound message restarts its quiet-time timer. */
@Injectable()
export class BotTurnScheduler extends DebounceScheduler {}
