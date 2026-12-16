import { Injectable } from '@nestjs/common';
import type { MachineActor } from '../../../platform/machines/machine.rules.js';
import { runMachine } from '../../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { BotLanguage, BotLevel } from '../../../generated/prisma/enums.js';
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
   * The only writer of `Conversation.language`: the language of the customer's message (the bot's turn), or the
   * one staff chose. `ifIs` writes only over that language, so a turn never undoes what staff set meanwhile.
   */
  async setLanguage(conversationId: string, language: BotLanguage, ifIs?: BotLanguage): Promise<BotLanguage> {
    const r = await this.prisma.conversation.updateMany({ where: { id: conversationId, ...(ifIs ? { language: ifIs } : {}) }, data: { language } });
    if (r.count === 0 && !ifIs) throw domainError('conversation_not_found');
    return language;
  }

  /**
   * `reason` is why the bot handed over (`staffCallReason`). The app still lists and explains a handover by the old
   * `status` and `staffCallReason`, so a move keeps them in step until the cutover removes them.
   */
  async move(tx: Tx, conversationId: string, event: ControlMachineEvent, actor: MachineActor, pausedUntil?: Date, actorId?: string, reason?: string, details?: string) {
    // A handover always says why: staff read this text in the app (Roee, 2026-12-16).
    if (event === 'bot_escalated' && !details?.trim()) throw new Error('A handover to staff needs an explanation (details)');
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
            data: { control: to, pausedUntil: to === 'paused' ? pausedUntil : null, ...legacyStatus(event, to, reason, details) },
          })
        ).count === 1,
    });
  }
}

function legacyStatus(event: ControlMachineEvent, to: string, reason?: string, details?: string) {
  if (event === 'bot_escalated') {
    const why = reason ?? 'unhandled_query';
    return { status: 'escalated' as const, isStaffCalled: true, staffCallReason: why, staffCallContext: { reason: why, details: details!.trim() } };
  }
  if (to === 'staff') return { status: 'staff_handling' as const };
  if (to === 'bot') return { status: 'bot_active' as const, isStaffCalled: false, staffCallReason: null, staffCallContext: Prisma.DbNull };
  return {};
}
