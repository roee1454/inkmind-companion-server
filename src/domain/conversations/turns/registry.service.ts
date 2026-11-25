import { Injectable } from '@nestjs/common';
import { DebounceScheduler } from '../../../platform/common/concurrency/debounce-scheduler.js';

/** One pending bot turn per conversation: every new inbound message restarts its quiet-time timer. */
@Injectable()
export class BotTurnScheduler extends DebounceScheduler {}

/**
 * One AbortController per conversation. When a new inbound message arrives mid-turn the webhook aborts
 * the in-flight model call, so the bot never answers from stale context. The engine registers the
 * controller for the turn it is about to run and releases it when done; both sides share this instance.
 */
@Injectable()
export class TurnRegistry {
  readonly controllers = new Map<string, AbortController>();

  constructor(private readonly scheduler: BotTurnScheduler) {}

  register(conversationId: string): AbortController {
    const controller = new AbortController();
    this.controllers.set(conversationId, controller);
    return controller;
  }

  release(conversationId: string, controller: AbortController): void {
    // Only the owner removes it, so a newer turn's controller is not dropped.
    if (this.controllers.get(conversationId) === controller)
      this.controllers.delete(conversationId);
  }

  /** Cancels a running turn. True if one was actually aborted. */
  abort(conversationId: string): boolean {
    const controller = this.controllers.get(conversationId);
    if (!controller) return false;
    controller.abort();
    this.controllers.delete(conversationId);
    return true;
  }

  /** Cancels the pending debounce timer and any in-flight turn (a staff action takes over). */
  cancelPending(conversationId: string): boolean {
    this.scheduler.cancel(conversationId);
    return this.abort(conversationId);
  }
}
