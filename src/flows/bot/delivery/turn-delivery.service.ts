import { Injectable, Logger } from '@nestjs/common';
import type { WhatsAppClient } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { ConversationState } from '../../../generated/prisma/enums.js';
import type { CustomerLanguage } from '../../../domain/whatsapp/customer-text.rules.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { mayStillSend } from '../turn/turn.rules.js';
import { Escalator } from './escalator.service.js';
import { guardOutbound } from './outbound-guard.rules.js';

/** What a send reads of the running turn; the turn's tool context. Mutable: an escalation here is mirrored into it. */
export interface OutboundTurn {
  conversationId: string;
  customerLanguage: CustomerLanguage;
  conversationState: ConversationState;
  conversationStatus?: string;
  staffCallReason?: string | null;
  waClient?: WhatsAppClient;
  /** The customer sent a picture in this conversation, so thanking them for one is true. */
  customerSentImage?: boolean;
  signal?: AbortSignal;
}

export type GuardedSend =
  | { status: 'sent'; depositHeld: boolean }
  | { status: 'not_sent'; why: 'empty' | 'stale' }
  | { status: 'leak'; reason: string; excerpt: string };

const DEPOSIT_ESCALATION_REASON = 'unhandled_query';

/** Sends the bot's reply, unless the turn went stale while the model was answering. */
@Injectable()
export class BotTurnDelivery {
  private readonly logger = new Logger(BotTurnDelivery.name);

  constructor(
    private readonly conversations: ConversationsService,
    private readonly messages: MessagesService,
    private readonly escalator: Escalator,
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

  /**
   * Sends model-written text through the outbound guards (outbound-guard.rules.ts): the final reply and
   * every `send_message` part. A deposit verdict hands the conversation to staff before the corrected text
   * goes out; text that exposes the prompt is never sent, and the caller decides how the turn ends.
   */
  async sendGuarded(input: {
    turn: OutboundTurn;
    to: string;
    text: string;
    /** The newest inbound message this text answers; only the final reply passes it. */
    answered?: string;
  }): Promise<GuardedSend> {
    const { turn } = input;
    const { conversationId } = turn;
    const check = guardOutbound(input.text, {
      customerSentImage: Boolean(turn.customerSentImage),
      language: turn.customerLanguage,
    });
    if (check.leak) {
      return {
        status: 'leak',
        reason: check.leak,
        excerpt: input.text.slice(0, 200),
      };
    }
    if (!check.text) return { status: 'not_sent', why: 'empty' };
    const depositHeld = check.depositVerdict.length > 0;
    if (depositHeld) {
      // Escalating a conversation staff just took over would take it back from them.
      if (!(await this.stillOurs(turn)))
        return { status: 'not_sent', why: 'stale' };
      this.logger.warn(
        `deposit verdict held back conv=${conversationId}: ${check.depositVerdict.join(' ').slice(0, 200)}`,
      );
      const escalated = await this.escalator.escalate(
        conversationId,
        DEPOSIT_ESCALATION_REASON,
        'שאלה על מקדמה מחכה להחלטה שלכם',
        `הבוט ניסה לקבוע ללקוח מה יקרה למקדמה: "${check.depositVerdict.join(' ').slice(0, 300)}". המשפט לא נשלח, והלקוח קיבל הודעה שהצוות יחזור אליו בנושא המקדמה.`,
      );
      if (escalated) {
        turn.conversationStatus = 'escalated';
        turn.staffCallReason = DEPOSIT_ESCALATION_REASON;
      }
    }
    const sent = await this.send({
      conversationId,
      to: input.to,
      text: check.text,
      answered: input.answered,
      live: turn,
      waClient: turn.waClient,
      signal: turn.signal,
    });
    return sent
      ? { status: 'sent', depositHeld }
      : { status: 'not_sent', why: 'stale' };
  }

  private async stillOurs(turn: OutboundTurn): Promise<boolean> {
    if (turn.signal?.aborted) return false;
    return mayStillSend(
      await this.conversations.find(turn.conversationId),
      turn,
    );
  }

  /** Sends `text`, stores it and marks the inbound message answered. False when the reply was dropped. */
  private async send(input: {
    conversationId: string;
    to: string;
    text: string;
    answered: string | undefined;
    live: OutboundTurn;
    waClient: WhatsAppClient | undefined;
    signal: AbortSignal | undefined;
  }): Promise<boolean> {
    const { conversationId, live } = input;
    if (input.signal?.aborted) {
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
