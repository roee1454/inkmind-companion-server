import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { DepositState } from '../../../generated/prisma/enums.js';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { depositMachine, type DepositMachineEvent, type DepositMachineFacts } from '../machine/machine.rules.js';

/** The only writer of `deposits`: what an appointment's deposit waits for. The money is `payments` rows. */
@Injectable()
export class DepositService {
  constructor(private readonly prisma: PrismaService) {}

  /** A moved appointment's deposit goes with it to the new one, as it stands (A8, A15). */
  async moveToAppointment(tx: Tx, depositId: string, appointmentId: string): Promise<void> {
    await tx.deposit.update({ where: { id: depositId }, data: { appointmentId } });
  }

  create(tx: Tx, input: { appointmentId: string; amount: number; state: Extract<DepositState, 'awaiting_form' | 'required'> }) {
    return tx.deposit.create({ data: input });
  }

  forAppointment(appointmentId: string, db: Tx | PrismaService = this.prisma) {
    return db.deposit.findUnique({ where: { appointmentId } });
  }

  /** The rejection count is the machine's own fact, so the caller never computes it. */
  async move(
    tx: Tx,
    id: string,
    event: DepositMachineEvent,
    actor: MachineActor,
    data: Omit<Prisma.DepositUncheckedUpdateInput, 'state' | 'version'> = {},
    actorId?: string,
  ) {
    const row = await tx.deposit.findUniqueOrThrow({ where: { id } });
    const facts: DepositMachineFacts = { rejections: row.rejections, ...(event === 'review_timer_due' ? { reviewReminders: await this.reviewReminders(tx, id) } : {}) };
    return runMachine(tx, {
      def: depositMachine,
      entity: 'deposits',
      row,
      event,
      facts,
      actor,
      actorId,
      write: async (to, version) => {
        // No move leads to not_required: a deposit that is not required has no row.
        if (to === 'not_required') return false;
        const r = await tx.deposit.updateMany({
          where: { id, version },
          data: {
            ...data,
            state: to,
            version: nextVersion(row.state, to),
            ...(event === 'staff_rejected' ? { rejections: { increment: 1 } } : {}),
          },
        });
        return r.count === 1;
      },
    });
  }

  private async reviewReminders(tx: Tx, id: string): Promise<number> {
    const entered = await tx.stateTransition.findFirst({
      where: { entity: 'deposits', entityId: id, to: 'proof_received', outcome: 'APPLIED', NOT: { from: 'proof_received' } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (!entered) return 0;
    return tx.stateTransition.count({ where: { entity: 'deposits', entityId: id, event: 'review_timer_due', outcome: 'APPLIED', createdAt: { gte: entered.createdAt } } });
  }
}
