import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import { nextVersion, runMachine } from '../../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import {
  healthFormMachine,
  type HealthFormMachineEvent,
  type HealthFormMachineFacts,
} from '../machine/machine.rules.js';

/** The only writer of `health_forms`: a form sent for one appointment, found by its link's token. */
@Injectable()
export class HealthFormService {
  constructor(private readonly prisma: PrismaService) {}

  /** A new form in `sent`, with an unguessable token for its link. */
  create(tx: Tx, input: { customerId: string; appointmentId: string }) {
    return tx.healthForm.create({ data: { ...input, token: randomBytes(24).toString('base64url') } });
  }

  byToken(token: string) {
    return this.prisma.healthForm.findUnique({ where: { token }, include: { appointment: { select: { participant: true } } } });
  }

  /**
   * A move to another time carries a form still open (sent, or flagged and in review) to the new appointment (B-03). The
   * signed form of someone the customer booked for goes too: it is kept on their appointment only (B-28).
   */
  async carry(tx: Tx, fromAppointmentId: string, toAppointmentId: string, forParticipant: boolean): Promise<boolean> {
    const r = await tx.healthForm.updateMany({ where: { appointmentId: fromAppointmentId, state: { in: ['sent', 'staff_review', ...(forParticipant ? (['signed'] as const) : [])] } }, data: { appointmentId: toAppointmentId } });
    return r.count > 0;
  }

  forAppointment(appointmentId: string, db: Tx | PrismaService = this.prisma) {
    return db.healthForm.findFirst({ where: { appointmentId }, orderBy: { createdAt: 'desc' } });
  }

  async move(
    tx: Tx,
    id: string,
    event: HealthFormMachineEvent,
    facts: HealthFormMachineFacts,
    actor: MachineActor,
    data: Omit<Prisma.HealthFormUncheckedUpdateInput, 'state' | 'version'> = {},
    actorId?: string,
  ) {
    const row = await tx.healthForm.findUniqueOrThrow({ where: { id } });
    return runMachine(tx, {
      def: healthFormMachine,
      entity: 'health_forms',
      row,
      event,
      facts,
      actor,
      actorId,
      write: async (to, version) => {
        // No move leads to not_required: a form that is not required has no row.
        if (to === 'not_required') return false;
        const r = await tx.healthForm.updateMany({
          where: { id, version },
          data: { ...data, state: to, version: nextVersion(row.state, to) },
        });
        return r.count === 1;
      },
    });
  }
}
