import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';

export const NO_PHONE = 'ללקוח/ה הזה/ו אין מספר טלפון שמור.';

/** The one way the assistant puts a WhatsApp message in front of a customer (after approval). */
@Injectable()
export class AssistantMessageSender {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: CustomerMessaging,
  ) {}

  async send(customerId: string, text: string, actor: AuthUser) {
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    if (!customer.phone) throw new Error(NO_PHONE);
    await this.messaging.send(
      { customerId },
      { type: 'text', body: text },
      { senderType: 'staff', senderStaffId: actor.id },
    );
  }
}
