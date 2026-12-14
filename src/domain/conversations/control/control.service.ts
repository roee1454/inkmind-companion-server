import { Injectable } from '@nestjs/common';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import { runMachine } from '../../../platform/machines/run-machine.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { controlMachine, type ControlMachineEvent } from '../machine/machine.rules.js';

/**
 * The only writer of `Conversation.control`: who answers the customer. Conversations have no version
 * column, so the write compares the control it read instead.
 */
@Injectable()
export class ConversationControlService {
  async move(tx: Tx, conversationId: string, event: ControlMachineEvent, actor: MachineActor, pausedUntil?: Date, actorId?: string) {
    const row = await tx.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { id: true, control: true } });
    return runMachine(tx, {
      def: controlMachine,
      entity: 'conversations',
      row: { id: row.id, state: row.control, version: 0 },
      event,
      facts: {},
      actor,
      actorId,
      write: async (to) =>
        (
          await tx.conversation.updateMany({
            where: { id: conversationId, control: row.control },
            data: { control: to, pausedUntil: to === 'paused' ? (pausedUntil ?? null) : null },
          })
        ).count === 1,
    });
  }
}
