import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Conversation } from '../../generated/prisma/client.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { ConversationFactsLoader } from '../../domain/conversations/conversation-facts.loader.js';
import { ConversationStateService } from '../../domain/conversations/state/state.service.js';
import { toConversationState } from '../../domain/conversations/state/state.rules.js';
import {
  bookingSessionStart,
  resolveInboundRouting,
  type InboundFacts,
  type InboundRouting,
} from '../../domain/conversations/turns/inbound-routing.rules.js';

/**
 * What a customer's message does to a conversation that finished its last booking: loads the facts,
 * decides (`inbound-routing.rules.ts`) and applies the decision through the state machine, never by a
 * direct state write.
 */
@Injectable()
export class InboundRoutingService {
  private readonly logger = new Logger(InboundRoutingService.name);

  constructor(
    private readonly conversations: ConversationsService,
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

  /**
   * Decides and applies. `conversation` is refreshed in place for the rest of the webhook and the bot turn.
   * `messageAt` is when WhatsApp stamped the customer's message.
   */
  async route(
    conversation: Conversation,
    options: {
      hasUpcomingAppointment: boolean;
      aiEnabled: boolean;
      now: Date;
      messageAt: Date;
    },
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
    await this.apply(
      conversation,
      routing,
      bookingSessionStart(options.messageAt, options.now),
    );
    return routing;
  }

  private async apply(
    conversation: Conversation,
    routing: InboundRouting,
    sessionStart: Date,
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
          ? { tattooInfo: Prisma.DbNull, bookingSessionStartedAt: sessionStart }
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
            ? { tattooInfo: null, bookingSessionStartedAt: sessionStart }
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
      await this.conversations.reactivateBot(conversation.id).catch(() => null);
      Object.assign(conversation, status);
    }
  }
}
