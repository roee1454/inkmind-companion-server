import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { conversationLock } from '../../../platform/common/concurrency/keyed-lock.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import {
  BotTurnScheduler,
  TurnRegistry,
} from '../../../domain/conversations/turns/registry.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { ConversationTurnQueue } from './turn.queue.js';
import { INBOUND_MESSAGE_DEBOUNCE_MS } from '../turn/turn.rules.js';
import { BotTurnService } from '../turn/turn.service.js';

/** Starts the bot's turns: after a customer has stopped writing, and when staff hand a conversation back. */
@Injectable()
export class BotTurnTrigger implements OnModuleInit {
  private readonly logger = new Logger(BotTurnTrigger.name);

  constructor(
    private readonly bus: EventBus,
    private readonly scheduler: BotTurnScheduler,
    private readonly registry: TurnRegistry,
    private readonly queue: ConversationTurnQueue,
    private readonly turns: BotTurnService,
    private readonly gateway: WhatsAppGateway,
    private readonly conversations: ConversationsService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.bus.on('message.received', (message) => this.onMessage(message));
    this.bus.on('bot.turn-requested', (request) => this.onRequested(request));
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
    // The new engine answers instead (flows/booking-engine/inbound).
    if ((await this.settings.get()).botEngine === 'machines') return;
    const { conversationId, customerId, wamid } = message;
    // The turn under way read the conversation before this message: its answer would be stale.
    this.registry.abort(conversationId);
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

  /** Staff handed a conversation back and asked for the bot's turn now: it runs in the background, as the resume request does not wait for it. */
  private onRequested(request: {
    conversationId: string;
    customerId: string;
    force: boolean;
  }): void {
    const { conversationId, customerId, force } = request;
    void this.settings
      .get()
      .then(({ botEngine }) => {
        // The new engine answers a hand-back itself.
        if (botEngine === 'machines') return;
        return conversationLock.runExclusive(conversationId, () => this.turns.run(conversationId, customerId, { force }));
      })
      .catch((error) => this.logger.error('bot turn on resume failed', error));
  }

  private setPhase(id: string, phase: 'cooldown' | 'typing') {
    return this.conversations.setBotTurnPhase(id, phase).catch(() => null);
  }
}
