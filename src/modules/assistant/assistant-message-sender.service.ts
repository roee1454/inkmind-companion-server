import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { CustomerMessenger } from '../conversation-actions/customer-messenger.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';

export const NO_PHONE = 'ללקוח/ה הזה/ו אין מספר טלפון שמור.';
const WINDOW_MESSAGE =
  'לא ניתן לשלוח הודעה — הלקוח/ה מחוץ לחלון 24 השעות של וואטסאפ. יש ליצור קשר באמצעות תבנית מאושרת או בדרך אחרת.';
const FAILED_PREFIX = 'שליחת ההודעה נכשלה';

/** The one way the assistant puts a WhatsApp message in front of a customer (after approval). */
@Injectable()
export class AssistantMessageSender {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messenger: CustomerMessenger,
    private readonly gateway: WhatsAppGateway,
  ) {}

  /**
   * Sends and stores the message. A customer without a conversation gets one only after WhatsApp
   * accepted the send, so a refused message leaves no empty conversation behind.
   */
  async send(customerId: string, text: string, actor: AuthUser) {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    if (!customer.phone) throw new Error(NO_PHONE);
    const existing = await this.prisma.conversation.findUnique({
      where: { customerId },
      include: { customer: true },
    });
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
    const conversation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.conversation.create({
        data: {
          customerId,
          state: 'COLLECTING_INFO',
          status: 'staff_handling',
          lastMessageAt: new Date(),
        },
      });
      await tx.stateTransition.create({
        data: {
          entity: 'conversations',
          entityId: created.id,
          from: null,
          to: 'COLLECTING_INFO',
          actor: 'staff',
          reason: 'mcp_started_conversation',
        },
      });
      return created;
    });
    await this.messenger.store(conversation.id, wamid, text, 'text', options);
  }
}
