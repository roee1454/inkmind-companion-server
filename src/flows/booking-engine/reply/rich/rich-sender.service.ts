import { Injectable, Logger } from '@nestjs/common';
import { CustomerMessenger } from '../../../../domain/whatsapp/customer-messenger.service.js';
import { CARD_BUTTON, CARDS_TEXT, cardsAsText, type RichMessage } from './rich.rules.js';

/** Sends the pin and the artist cards of a reply, after its text. Never throws: the text already answered the customer. */
@Injectable()
export class RichSender {
  private readonly logger = new Logger(RichSender.name);

  constructor(private readonly messenger: CustomerMessenger) {}

  async send(conversationId: string, messages: readonly RichMessage[] = []): Promise<void> {
    for (const message of messages) {
      try {
        await this.sendOne(conversationId, message);
      } catch (error) {
        this.logger.warn(`conv=${conversationId} ${message.kind} not sent: ${String(error)}`);
      }
    }
  }

  private async sendOne(conversationId: string, message: RichMessage): Promise<void> {
    const conversation = await this.messenger.load(conversationId);
    if (message.kind === 'location') {
      await this.messenger.sendLocation(conversation, message.location, { senderType: 'ai_bot' });
      return;
    }
    const cards = message.cards.map((c) => ({ picture: c.picture, text: c.name, button: CARD_BUTTON, url: c.portfolio }));
    try {
      await this.messenger.sendCarousel(conversation, { text: CARDS_TEXT, cards }, cardsAsText(message.cards), { senderType: 'ai_bot' });
    } catch (error) {
      this.logger.warn(`conv=${conversationId} artist cards refused, sending the list: ${String(error)}`);
      if (message.instead) await this.messenger.sendText(conversation, message.instead, { senderType: 'ai_bot' });
    }
  }
}
