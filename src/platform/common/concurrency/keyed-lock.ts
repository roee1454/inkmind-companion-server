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
    // Swallow the previous run's rejection here only for sequencing — the original caller of
    // that run still sees its own error through its own `await`.
    const work = prev.catch(() => {}).then(fn);
    // The next caller waits for `fn` itself, even after this caller timed out: a timeout gives up waiting,
    // it never lets two runs of one key overlap (B-31).
    const tail = work.catch(() => {});
    this.chains.set(key, tail);
    void tail.then(() => {
      if (this.chains.get(key) === tail) this.chains.delete(key);
    });
    if (timeoutMs <= 0) return work;

    let timer: NodeJS.Timeout | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`KeyedLock timeout after ${timeoutMs}ms for key "${key}"`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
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
