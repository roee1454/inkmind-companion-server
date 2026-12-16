import { Injectable, Logger } from '@nestjs/common';
import type { AppointmentKind } from '../../../generated/prisma/enums.js';
import { Prisma, type Conversation } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { ConversationFactsLoader } from '../../conversation-state/conversation-facts.loader.js';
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
    private readonly facts: ConversationFactsLoader,
  ) {}

  /** The facts the decision rests on, for one conversation. */
  loadFacts(
    conversation: Conversation,
    hasUpcomingAppointment: boolean,
    now: Date,
  ): Promise<InboundFacts> {
    return this.facts.load(conversation, hasUpcomingAppointment, now);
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
        staffCallDetails: null,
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
          staffCallDetails: null,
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
