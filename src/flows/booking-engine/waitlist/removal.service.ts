import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { BookingEngineService } from '../booking-engine.service.js';

/**
 * BC-151: staff take an entry off the list in the app. The customer is told nothing; a slot the entry was
 * offered passes to the next in line, who is told after the commit like any other offer.
 */
@Injectable()
export class WaitlistRemoval {
  constructor(private readonly engine: BookingEngineService) {}

  async byStaff(id: string, staffId: string): Promise<void> {
    const { result } = await this.engine.run(async (tx, steps) => {
      if (!(await tx.waitlistEntry.findUnique({ where: { id }, select: { id: true } }))) throw domainError('waitlist_entry_not_found');
      return this.engine.waitlist(tx, steps, id, 'left', 'staff', undefined, undefined, staffId);
    });
    if (!result.ok) throw domainError('waitlist_entry_not_waiting');
  }
}
