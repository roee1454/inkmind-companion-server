import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  EventsService,
  type InboundMessageEvent,
} from '../../../infra/events/events.service.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import {
  type InboundMessageHandler,
  type InboundMessageParams,
} from '../../whatsapp/webhook/inbound-message-handler.js';
import { WhatsAppGateway } from '../../whatsapp/whatsapp.gateway.js';
import { BotTurnRunner } from './bot-turn-runner.js';
import { BotTurnScheduler } from './bot-turn.scheduler.js';
import { ConversationTurnQueue } from './conversation-turn.queue.js';
import { INBOUND_MESSAGE_DEBOUNCE_MS } from './turn-timing.js';

/**
 * Listens for inbound customer messages and schedules bot turns after debounce.
 * Keeps WhatsApp webhook decoupled from the bot turn lifecycle.
 */
@Injectable()
export class BotTurnInboundService implements InboundMessageHandler, OnModuleInit {
  private readonly logger = new Logger(BotTurnInboundService.name);

  constructor(
    private readonly events: EventsService,
    private readonly scheduler: BotTurnScheduler,
    private readonly queue: ConversationTurnQueue,
    private readonly runner: BotTurnRunner,
    private readonly gateway: WhatsAppGateway,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.events.inboundStream.subscribe((event) => {
      this.handleInbound(event).catch((error) =>
        this.logger.error('Failed to handle inbound bot turn', error),
      );
    });
  }

  async handleInbound(event: InboundMessageParams | InboundMessageEvent): Promise<void> {
    this.runner.abort(event.conversationId);
    await this.scheduleTurn(event.conversationId, event.customerId, event.wamid);
  }

  private async scheduleTurn(
    conversationId: string,
    customerId: string,
    wamid: string,
  ): Promise<void> {
    const runTurn = async () => {
      try {
        if (this.gateway.isConfigured()) {
          await this.gateway
            .client()
            .sendTypingIndicator(wamid)
            .catch((error) =>
              this.logger.warn(`typing indicator failed: ${String(error)}`),
            );
        }
        await this.setPhase(conversationId, 'typing');
        await this.queue.enqueueTurn({
          conversationId,
          customerId,
        });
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

  private setPhase(id: string, botTurnPhase: 'cooldown' | 'typing') {
    return this.prisma.conversation
      .update({ where: { id }, data: { botTurnPhase } })
      .catch(() => null);
  }
}
