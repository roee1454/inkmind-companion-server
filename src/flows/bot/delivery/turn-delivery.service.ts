import { Injectable, Logger } from '@nestjs/common';
import type { WhatsAppClient } from '../../../integrations/whatsapp/whatsapp.client.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { mayStillSend } from '../turn/turn.rules.js';
import type { BotToolsContext } from '../generation/tools.service.js';

/** Sends the bot's reply, unless the turn went stale while the model was answering. */
@Injectable()
export class BotTurnDelivery {
  private readonly logger = new Logger(BotTurnDelivery.name);

  constructor(
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
  ) {}

  /** Sends a text that does not answer a particular message (a failure notice), stored like any bot message. */
  async sendNotice(input: {
    conversationId: string;
    to: string;
    text: string;
    waClient: WhatsAppClient | undefined;
  }): Promise<void> {
    if (!input.waClient) return;
    const { wamid } = await input.waClient.sendText({
      to: input.to,
      body: input.text,
    });
    await this.messages.record({
      conversationId: input.conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'ai_bot',
      type: 'text',
      body: input.text,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
    });
  }

  /** Sends `text`, stores it and marks the inbound message answered. False when the reply was dropped. */
  async send(input: {
    conversationId: string;
    to: string;
    text: string;
    /** The newest inbound message this reply answers. */
    answered: string | undefined;
    live: BotToolsContext;
    waClient: WhatsAppClient | undefined;
    signal: AbortSignal;
  }): Promise<boolean> {
    const { conversationId, live } = input;
    if (input.signal.aborted) {
      this.logger.log(`conv=${conversationId} turn aborted before sendText`);
      return false;
    }
    const fresh = await this.conversations.find(conversationId);
    if (!mayStillSend(fresh, live)) {
      this.logger.log(
        `conv=${conversationId} aborted before sendText: conversation status/state changed (${fresh?.status}/${fresh?.state})`,
      );
      return false;
    }

    if (!input.waClient) throw new Error('WhatsApp credentials not configured');
    const { wamid } = await input.waClient.sendText({
      to: input.to,
      body: input.text,
    });
    await this.messages.record({
      conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'ai_bot',
      type: 'text',
      body: input.text,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
    });
    if (input.answered) {
      await this.conversations.markProcessed(conversationId, input.answered);
    }
    return true;
  }
}
