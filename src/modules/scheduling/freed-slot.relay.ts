import { Global, Injectable, Logger, Module } from '@nestjs/common';

/** An appointment's slot that is free again (cancelled or replaced), as the waitlist needs to see it. */
export interface FreedSlot {
  id: string;
  staffId: string | null;
  startTime: Date;
  durationMinutes: number;
}

type FreedListener = (slot: FreedSlot) => Promise<void>;

/**
 * Tells whoever cares that a slot is free again. The calendar and the bot cancel appointments; the
 * waitlist matcher lives in the assistant, which depends on both, so it registers here instead of
 * being imported (Nest modules cannot import each other in a circle). A listener's failure is
 * logged and never fails the cancellation that freed the slot.
 */
@Injectable()
export class FreedSlotRelay {
  private readonly logger = new Logger(FreedSlotRelay.name);
  private readonly listeners: FreedListener[] = [];

  onFreed(listener: FreedListener): void {
    this.listeners.push(listener);
  }

  async freed(slot: FreedSlot): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener(slot);
      } catch (error) {
        this.logger.error(
          `handling the freed slot ${slot.id} failed: ${String(error)}`,
        );
      }
    }
  }
}

@Global()
@Module({ providers: [FreedSlotRelay], exports: [FreedSlotRelay] })
export class FreedSlotModule {}
