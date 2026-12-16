import { Injectable } from '@nestjs/common';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import { runMachine } from '../../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { BotLevel } from '../../../generated/prisma/enums.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { controlMachine, type ControlMachineEvent } from '../machine/machine.rules.js';

/**
 * The only writer of `Conversation.control`: who answers the customer. Conversations have no version
 * column, so the write compares the control it read instead.
 */
@Injectable()
export class ConversationControlService {
  constructor(private readonly prisma: PrismaService) {}

  /** The only writer of `Conversation.botLevelOverride`. */
  async setBotLevel(conversationId: string, level: BotLevel | null): Promise<BotLevel | null> {
    const r = await this.prisma.conversation.updateMany({ where: { id: conversationId }, data: { botLevelOverride: level } });
    if (r.count === 0) throw domainError('conversation_not_found');
    return level;
  }

  /**
   * `reason` is why the bot handed over (`staffCallReason`). The app still lists and explains a handover by the old
   * `status` and `staffCallReason`, so a move keeps them in step until the cutover removes them.
   */
  async move(tx: Tx, conversationId: string, event: ControlMachineEvent, actor: MachineActor, pausedUntil?: Date, actorId?: string, reason?: string) {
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
            // Staff writing during a pause keeps its time (undefined leaves the column).
            data: { control: to, pausedUntil: to === 'paused' ? pausedUntil : null, ...legacyStatus(event, to, reason) },
          })
        ).count === 1,
    });
  }
}

function legacyStatus(event: ControlMachineEvent, to: string, reason?: string) {
  if (event === 'bot_escalated') return { status: 'escalated' as const, isStaffCalled: true, staffCallReason: reason ?? 'unhandled_query' };
  if (to === 'staff') return { status: 'staff_handling' as const };
  if (to === 'bot') return { status: 'bot_active' as const, isStaffCalled: false, staffCallReason: null };
  return {};
}
