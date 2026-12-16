import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { conversationLink } from '../notifications/notifications.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';

/** Hands a conversation to staff with a reason and tells them why. */
@Injectable()
export class Escalator {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async escalate(
    conversationId: string,
    reason: string,
    title: string,
    details: string,
  ): Promise<void> {
    const conversation = await this.prisma.conversation
      .findUnique({ where: { id: conversationId }, select: { status: true } })
      .catch(() => null);
    // Already escalated: skip the notification so staff is not told twice.
    if (conversation?.status === 'escalated') return;

    await this.prisma.conversation
      .update({
        where: { id: conversationId },
        data: {
          status: 'escalated',
          isStaffCalled: true,
          staffCallReason: reason,
          staffCallDetails: details,
        },
      })
      .catch(() => null);
    await this.notifications
      .create({
        title,
        message: details,
        type: 'error',
        link: conversationLink(conversationId),
      })
      .catch(() => null);
  }
}
