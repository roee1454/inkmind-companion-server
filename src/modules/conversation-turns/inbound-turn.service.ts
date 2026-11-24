import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { BotTurnScheduler } from '../../domain/conversations/turn-registry.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import { BotTurnRunner } from './bot-turn-runner.js';
import { ConversationTurnQueue } from './conversation-turn.queue.js';
import { INBOUND_MESSAGE_DEBOUNCE_MS } from './turn-timing.js';

/** Starts the bot's turn when a customer's message arrives, once they have stopped writing. */
@Injectable()
export class InboundTurnService implements OnModuleInit {
  private readonly logger = new Logger(InboundTurnService.name);

  constructor(
    private readonly bus: EventBus,
    private readonly scheduler: BotTurnScheduler,
    private readonly queue: ConversationTurnQueue,
    private readonly runner: BotTurnRunner,
    private readonly gateway: WhatsAppGateway,
    private readonly conversations: ConversationsService,
  ) {}

  onModuleInit(): void {
    this.bus.on('message.received', (message) => this.onMessage(message));
  }

  /**
   * Waits for the customer to finish writing: every new message restarts the timer. While waiting, the
   * app shows "waiting for more messages" (`botTurnPhase = cooldown`).
   */
  private async onMessage(message: {
    conversationId: string;
    customerId: string;
    wamid: string;
    botShouldAnswer: boolean;
  }): Promise<void> {
    if (!message.botShouldAnswer) return;
    const { conversationId, customerId, wamid } = message;
    this.runner.abort(conversationId);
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
        await this.setPhase(conversationId, 'typing');
        await this.queue.enqueueTurn({ conversationId, customerId });
      } catch (error) {
        this.logger.error('failed to enqueue conversation turn', error);
      }
    };
    this.scheduler.schedule(
      conversationId,
      INBOUND_MESSAGE_DEBOUNCE_MS,
      () => void runTurn(),
    );
    await this.setPhase(conversationId, 'cooldown');
  }

  private setPhase(id: string, phase: 'cooldown' | 'typing') {
    return this.conversations.setBotTurnPhase(id, phase).catch(() => null);
  }
}
