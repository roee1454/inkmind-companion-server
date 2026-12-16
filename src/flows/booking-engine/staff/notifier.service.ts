import { Injectable, Logger } from '@nestjs/common';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { staffNoticesFor } from './notify.rules.js';

/** Tells the team, after a commit, what the machines now wait for from them (new cards, reminders, handoffs). */
@Injectable()
export class StaffNotifier {
  private readonly logger = new Logger(StaffNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async afterCommit(steps: readonly EngineStep[]): Promise<void> {
    for (const { notice, step } of staffNoticesFor(steps)) {
      try {
        const conversationId = notice.link === 'cards' ? null : await this.conversationOf(step);
        const link = conversationId ? conversationLink(conversationId) : notice.link === 'conversation' ? undefined : '/bot-cards';
        await this.notifications.create({ title: notice.title, message: notice.message, type: notice.type, ...(link ? { link } : {}) });
      } catch (error) {
        // A notice never fails the move that caused it.
        this.logger.warn(`staff notice failed: ${String(error)}`);
      }
    }
  }

  private async conversationOf(step: EngineStep): Promise<string | null> {
    const byCustomer = async (customerId: string | undefined) =>
      customerId ? ((await this.prisma.conversation.findUnique({ where: { customerId }, select: { id: true } }))?.id ?? null) : null;
    switch (step.entity) {
      case 'conversations':
        return step.id;
      case 'booking_requests':
        return (await this.prisma.bookingRequest.findUnique({ where: { id: step.id }, select: { conversationId: true } }))?.conversationId ?? null;
      case 'appointments':
        return byCustomer((await this.prisma.appointment.findUnique({ where: { id: step.id }, select: { customerId: true } }))?.customerId);
      case 'deposits':
        return byCustomer(
          (await this.prisma.deposit.findUnique({ where: { id: step.id }, select: { appointment: { select: { customerId: true } } } }))?.appointment.customerId,
        );
      case 'health_forms':
        return byCustomer((await this.prisma.healthForm.findUnique({ where: { id: step.id }, select: { customerId: true } }))?.customerId);
      case 'waitlist':
        return byCustomer((await this.prisma.waitlistEntry.findUnique({ where: { id: step.id }, select: { customerId: true } }))?.customerId);
    }
  }
}
