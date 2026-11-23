import { Injectable } from '@nestjs/common';
import { Prisma, type Conversation } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ConversationFactsLoader } from '../conversation-state/conversation-facts.loader.js';
import { handBackToBot } from '../conversation-state/conversation-handoff.js';
import { ConversationStateService } from '../conversation-state/conversation-state.service.js';
import { toConversationState } from '../conversation-state/conversation-state.rules.js';
import { resolveInboundRouting } from '../conversation-state/inbound-routing.rules.js';

/**
 * What a customer's message does to a conversation that finished its last booking: loads the facts,
 * decides (`inbound-routing.rules.ts`) and applies the decision through the state machine, never by a
 * direct state write. A move that fails fails the event, so the bot never answers against a state the
 * routing meant to change.
 */
@Injectable()
export class InboundRoutingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
    private readonly facts: ConversationFactsLoader,
  ) {}

  /** The conversation as it is after the routing. */
  async route(
    conversation: Conversation,
    options: { hasUpcomingAppointment: boolean; aiEnabled: boolean; now: Date },
  ): Promise<Conversation> {
    const facts = await this.facts.load(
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
    if (routing.transition) {
      const { to, reason, clearProject, resetBooking } = routing.transition;
      const { conversation: moved } = await this.machine.transition(
        conversation.id,
        to,
        {
          actor: 'customer',
          reason,
          extra: {
            ...(routing.reactivateBot ? handBackToBot() : {}),
            staffCallReason: null,
            ...(resetBooking
              ? {
                  tattooInfo: Prisma.DbNull,
                  bookingSessionStartedAt: options.now,
                }
              : {}),
            ...(clearProject ? { activeProjectId: null } : {}),
          },
        },
      );
      return moved;
    }
    if (routing.reactivateBot)
      return this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { status: handBackToBot().status },
      });
    return conversation;
  }
}
