import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import { AssistantConversationReads } from '../reads/conversation-reads.service.js';
import { AssistantCustomerReads } from '../reads/customer-reads.service.js';

export const NO_PHONE = 'ללקוח/ה הזה/ו אין מספר טלפון שמור.';
const WINDOW_MESSAGE =
  'לא ניתן לשלוח הודעה — הלקוח/ה מחוץ לחלון 24 השעות של וואטסאפ. יש ליצור קשר באמצעות תבנית מאושרת או בדרך אחרת.';
const FAILED_PREFIX = 'שליחת ההודעה נכשלה';

/** The one way the assistant puts a WhatsApp message in front of a customer (after approval). */
@Injectable()
export class AssistantMessageSender {
  constructor(
    private readonly customers: AssistantCustomerReads,
    private readonly conversationReads: AssistantConversationReads,
    private readonly conversations: ConversationsService,
    private readonly messenger: CustomerMessenger,
    private readonly gateway: WhatsAppGateway,
  ) {}

  /**
   * Sends and stores the message. A customer without a conversation gets one only after WhatsApp
   * accepted the send, so a refused message leaves no empty conversation behind.
   */
  async send(customerId: string, text: string, actor: AuthUser) {
    const customer = await this.customers.customer(customerId);
    if (!customer.phone) throw new Error(NO_PHONE);
    const existing = await this.conversationReads.find({ customerId });
    const options = {
      senderType: 'staff' as const,
      senderStaffId: actor.id,
      windowMessage: WINDOW_MESSAGE,
      failedPrefix: FAILED_PREFIX,
    };
    if (existing) {
      await this.messenger.sendText(existing, text, options);
      return;
    }
    let wamid: string;
    try {
      ({ wamid } = await this.gateway
        .client()
        .sendText({ to: customer.phone, body: text }));
    } catch (error) {
      throw this.messenger.failure(error, WINDOW_MESSAGE, FAILED_PREFIX);
    }
    const conversation = await this.conversations.startForCustomer({
      customerId,
      state: 'COLLECTING_INFO',
      reason: 'mcp_started_conversation',
      now: new Date(),
      status: 'staff_handling',
      actor: 'staff',
    });
    await this.messenger.store(conversation.id, wamid, text, 'text', options);
  }
}
