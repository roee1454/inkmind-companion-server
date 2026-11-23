import { Injectable, Logger } from '@nestjs/common';
import type { Conversation, Customer } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { BotTurnControl } from '../bot/bot-turn-control.js';
import { ConversationTurnQueue } from '../conversation-turns/conversation-turn.queue.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';

/**
 * Waits for the customer to finish writing and then queues the bot's turn: every new message restarts the
 * timer. While waiting, the app shows "waiting for more messages" (`botTurnPhase = cooldown`).
 */
@Injectable()
export class InboundTurnScheduling {
  private readonly logger = new Logger(InboundTurnScheduling.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly turns: BotTurnControl,
    private readonly queue: ConversationTurnQueue,
  ) {}

  async schedule(
    conversation: Conversation,
    customer: Customer,
    wamid: string,
  ): Promise<void> {
    const runTurn = async () => {
      try {
        // The one moment the customer sees "typing": the bot is genuinely about to answer.
        if (this.gateway.isConfigured()) {
          await this.gateway
            .client()
            .sendTypingIndicator(wamid)
            .catch((error) =>
              this.logger.warn(`typing indicator failed: ${String(error)}`),
            );
        }
        await this.setPhase(conversation.id, 'typing');
        await this.queue.enqueueTurn({
          conversationId: conversation.id,
          customerId: customer.id,
        });
      } catch (error) {
        this.logger.error('failed to enqueue conversation turn', error);
      }
    };
    this.turns.scheduleAfterInbound(conversation.id, () => void runTurn());
    await this.setPhase(conversation.id, 'cooldown');
  }

  private setPhase(id: string, botTurnPhase: 'cooldown' | 'typing') {
    return this.prisma.conversation.update({
      where: { id },
      data: { botTurnPhase },
    });
  }
}
