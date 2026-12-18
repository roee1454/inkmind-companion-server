/**
 * Process-level debounce scheduler. Coordinates delayed execution of bot turns
 * when multiple media items are sent consecutively by a customer.
 */
export class DebounceScheduler {
  private timers = new Map<string, NodeJS.Timeout>();
  private callbacks = new Map<string, () => void>();

  schedule(key: string, delayMs: number, fn: () => void): void {
    this.cancel(key);
    this.callbacks.set(key, fn);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.callbacks.delete(key);
      fn();
    }, delayMs);
    // A pending turn must not keep the process alive on shutdown.
    timer.unref();
    this.timers.set(key, timer);
  }

  cancelAndRunNow(key: string, fn: () => void): void {
    const pendingFn = this.callbacks.get(key);
    this.cancel(key);
    if (pendingFn) {
      pendingFn();
    } else {
      fn();
    }
  }

  /** True while a turn for this key waits for its quiet time. */
  has(key: string): boolean {
    return this.timers.has(key);
  }

  cancel(key: string): void {
    const timer = this.timers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
    this.callbacks.delete(key);
  }
}
