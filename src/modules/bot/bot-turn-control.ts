import { Injectable } from '@nestjs/common';

/**
 * Quiet time after a customer's last message before the bot answers, so a burst (several lines, a few
 * photos) is read as one message and the bot never replies before it has seen the whole conversation.
 */
export const QUIET_TIME_MS = 10_000;

interface PendingTurn {
  timer: NodeJS.Timeout;
  start: () => void;
}

/**
 * Everything that decides whether a bot turn starts or keeps going: the quiet-time timer after a
 * customer's message, the abort of a turn still running on older context, and the cancellation by a staff
 * action. The turn itself registers with `begin`/`end`. Per process, like the conversation lock.
 */
@Injectable()
export class BotTurnControl {
  private readonly pending = new Map<string, PendingTurn>();
  private readonly running = new Map<string, AbortController>();

  /** A customer wrote: a turn running on older context is aborted and the quiet-time timer restarts. */
  scheduleAfterInbound(conversationId: string, start: () => void): void {
    this.abortRunning(conversationId);
    this.dropPending(conversationId);
    const timer = setTimeout(() => {
      this.pending.delete(conversationId);
      start();
    }, QUIET_TIME_MS);
    // A pending turn must not keep the process alive on shutdown.
    timer.unref();
    this.pending.set(conversationId, { timer, start });
  }

  /** Starts the pending turn now instead of waiting out the quiet time. */
  startPendingNow(conversationId: string): void {
    const pending = this.pending.get(conversationId);
    if (!pending) return;
    this.dropPending(conversationId);
    pending.start();
  }

  /** A staff action takes over: no pending turn, no running one. True if a turn was running. */
  cancel(conversationId: string): boolean {
    this.dropPending(conversationId);
    return this.abortRunning(conversationId);
  }

  /** The turn about to run; a newer inbound message or a staff action aborts its signal. */
  begin(conversationId: string): AbortController {
    const controller = new AbortController();
    this.running.set(conversationId, controller);
    return controller;
  }

  end(conversationId: string, controller: AbortController): void {
    // Only the owner removes it, so a newer turn's controller is not dropped.
    if (this.running.get(conversationId) === controller)
      this.running.delete(conversationId);
  }

  private dropPending(conversationId: string): void {
    const pending = this.pending.get(conversationId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(conversationId);
  }

  private abortRunning(conversationId: string): boolean {
    const controller = this.running.get(conversationId);
    if (!controller) return false;
    controller.abort();
    this.running.delete(conversationId);
    return true;
  }
}
