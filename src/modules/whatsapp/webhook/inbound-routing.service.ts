import { Injectable, Logger } from '@nestjs/common';
import type { AppointmentKind } from '../../../generated/prisma/enums.js';
import { Prisma, type Conversation } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { ConversationStateService } from '../../conversation-state/conversation-state.service.js';
import { toConversationState } from '../../conversation-state/conversation-state.rules.js';
import {
  resolveInboundRouting,
  type InboundFacts,
  type InboundRouting,
} from '../../conversation-state/inbound-routing.rules.js';

/**
 * What a customer's message does to a conversation that finished its last booking: loads the facts,
 * decides (`inbound-routing.rules.ts`) and applies the decision through the state machine, never by a
 * direct state write.
 */
@Injectable()
export class InboundRoutingService {
  private readonly logger = new Logger(InboundRoutingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
  ) {}

  /** The facts the decision rests on, for one conversation. */
  async loadFacts(
    conversation: Conversation,
    hasUpcomingAppointment: boolean,
    now: Date,
  ): Promise<InboundFacts> {
    const projectId = conversation.activeProjectId;
    const [project, lastFinished, enteredAt] = await Promise.all([
      projectId
        ? this.prisma.project.findUnique({ where: { id: projectId } })
        : null,
      projectId
        ? this.prisma.appointment.findFirst({
            where: {
              projectId,
              startTime: { lte: now },
              status: { in: ['completed', 'confirmed'] },
            },
            orderBy: { startTime: 'desc' },
            select: { kind: true, type: true },
          })
        : null,
      this.machine.stateEnteredAt(conversation.id),
    ]);
    return {
      hasUpcomingAppointment,
      activeProject: project
        ? {
            closed: Boolean(project.lostAt || project.completedAt),
            lastFinishedKind: lastFinished ? kindOf(lastFinished) : null,
          }
        : null,
      stateEnteredAt: enteredAt?.toISOString() ?? null,
    };
  }

  /** Decides and applies. `conversation` is refreshed in place for the rest of the webhook and the bot turn. */
  async route(
    conversation: Conversation,
    options: { hasUpcomingAppointment: boolean; aiEnabled: boolean; now: Date },
  ): Promise<InboundRouting> {
    const facts = await this.loadFacts(
      conversation,
      options.hasUpcomingAppointment,
      options.now,
    );
    const routing = resolveInboundRouting({
      state: toConversationState(conversation.state),
      status: conversation.status,
      lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
      aiEnabled: options.aiEnabled,
      facts,
      now: options.now,
    });
    await this.apply(conversation, routing, options.now);
    return routing;
  }

  private async apply(
    conversation: Conversation,
    routing: InboundRouting,
    now: Date,
  ): Promise<void> {
    const status = routing.reactivateBot
      ? ({ status: 'bot_active' } as const)
      : {};
    if (routing.transition) {
      const { to, reason, clearProject, resetBooking } = routing.transition;
      const extra: Omit<Prisma.ConversationUncheckedUpdateInput, 'state'> = {
        ...status,
        isStaffCalled: false,
        staffCallReason: null,
        ...(resetBooking
          ? { tattooInfo: Prisma.DbNull, bookingSessionStartedAt: now }
          : {}),
        ...(clearProject ? { activeProjectId: null } : {}),
      };
      try {
        await this.machine.transition(conversation.id, to, {
          actor: 'customer',
          reason,
          extra,
        });
        Object.assign(conversation, {
          ...status,
          isStaffCalled: false,
          staffCallReason: null,
          ...(resetBooking
            ? { tattooInfo: null, bookingSessionStartedAt: now }
            : {}),
          ...(clearProject ? { activeProjectId: null } : {}),
          state: to,
        });
      } catch (error) {
        this.logger.error(
          `inbound routing ${conversation.state} → ${to} failed for ${conversation.id}`,
          error,
        );
      }
      return;
    }
    if (routing.reactivateBot) {
      await this.prisma.conversation
        .update({ where: { id: conversation.id }, data: status })
        .catch(() => null);
      Object.assign(conversation, status);
    }
  }
}

function kindOf(row: {
  kind: AppointmentKind | null;
  type: string;
}): AppointmentKind {
  if (row.kind) return row.kind;
  return row.type === 'sketch' ? 'consultation' : 'session';
}
