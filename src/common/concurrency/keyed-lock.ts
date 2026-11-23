/**
 * In-process, in-memory mutex keyed by an arbitrary string, implemented as a per-key chained
 * promise queue. Operations queued under the same key run strictly one after another, in call
 * order; different keys run fully in parallel. Ported from a validated prior project's
 * `chat-lock.ts` (there: serializing per-WhatsApp-chat session read-modify-writes across a bot
 * turn, a staff resolution, and a manual CRM edit that would otherwise clobber each other).
 *
 * Only correct for a single Node process — if this app is ever horizontally scaled across
 * multiple instances, this in-memory `Map` stops being a shared lock and the same
 * serialization would need to move to something external (DB advisory lock, Redis, etc.).
 */
export class KeyedLock {
  private readonly chains = new Map<string, Promise<unknown>>();

  async runExclusive<T>(
    key: string,
    fn: () => Promise<T>,
    timeoutMs = 30_000,
  ): Promise<T> {
    const prev = this.chains.get(key) ?? Promise.resolve();

    let timer: NodeJS.Timeout | null = null;
    const timeoutPromise =
      timeoutMs > 0
        ? new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(
                new Error(
                  `KeyedLock timeout after ${timeoutMs}ms for key "${key}"`,
                ),
              );
            }, timeoutMs);
          })
        : null;

    const execute = async () => {
      try {
        if (timeoutPromise) {
          return await Promise.race([fn(), timeoutPromise]);
        }
        return await fn();
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    // Swallow the previous run's rejection here only for sequencing — the original caller of
    // that run still sees its own error through its own `await`.
    const run = prev.catch(() => {}).then(execute);
    this.chains.set(key, run);
    try {
      return await run;
    } finally {
      // Only clear if we're still the tail, so a newer queued op isn't dropped.
      if (this.chains.get(key) === run) this.chains.delete(key);
    }
  }
}

/** Serializes bot turns and lifecycle sends for the same conversation. */
export const conversationLock = new KeyedLock();

/** Serializes closing a session per appointment, so a double-submitted close-out cannot record its payments twice. */
export const closeOutLock = new KeyedLock();

/** Serializes customer and conversation creation per phone number, so two webhooks for a new number do not race. */
export const phoneLock = new KeyedLock();

/**
 * Serializes the check-availability-then-create-hold sequence per staff member, so two concurrent bookings
 * for the same artist and slot cannot both pass the overlap check. In-process, like the old server: correct
 * for one server process (the deployment today).
 */
export const bookingLock = new KeyedLock();
