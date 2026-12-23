import { Injectable, Logger } from '@nestjs/common';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import type { BlacklistMark } from '../../../domain/customers/blacklist/blacklist.rules.js';
import { CustomerBlacklist } from '../../../domain/customers/blacklist/blacklist.service.js';
import { PARKED_EFFECTS, parkedNotice, staffNoticesFor, withBlacklistWarning } from './notify.rules.js';

/** Tells the team, after a commit, what the machines now wait for from them (new cards, reminders, handoffs). */
@Injectable()
export class StaffNotifier {
  private readonly logger = new Logger(StaffNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly blacklist: CustomerBlacklist,
  ) {}

  async afterCommit(steps: readonly EngineStep[]): Promise<void> {
    for (const step of steps) if (step.entity === 'parked_questions') await this.parked(step);
    for (const { notice, step } of staffNoticesFor(steps)) {
      try {
        const conversationId = notice.link === 'cards' ? null : await this.conversationOf(step);
        const link = conversationId ? conversationLink(conversationId) : notice.link === 'conversation' ? undefined : '/bot-cards';
        // BC-102: a notice about a customer on the blacklist says so, so the decision is made knowing it.
        const mark = await this.markOf(step, conversationId);
        await this.notifications.create({ title: notice.title, message: withBlacklistWarning(notice.message, mark), type: mark ? 'warning' : notice.type, ...(link ? { link } : {}) });
      } catch (error) {
        // A notice never fails the move that caused it.
        this.logger.warn(`staff notice failed: ${String(error)}`);
      }
    }
  }

  /** BC-087: each parked question has its own notice, with its words; never deduplicated by effect. */
  private async parked(step: EngineStep): Promise<void> {
    for (const effect of step.effects.filter((e) => PARKED_EFFECTS.includes(e))) {
      try {
        const q = await this.prisma.parkedQuestion.findUnique({
          where: { id: step.id },
          select: { question: true, askCount: true, createdAt: true, conversationId: true, customer: { select: { name: true } }, conversation: { select: { whatsappWindowExpiresAt: true } } },
        });
        if (!q) return;
        const now = new Date();
        const notice = parkedNotice(effect, {
          customerName: q.customer.name,
          question: q.question,
          askCount: q.askCount,
          hoursWaiting: Math.max(1, Math.round((now.getTime() - q.createdAt.getTime()) / 3_600_000)),
          window: q.conversation.whatsappWindowExpiresAt,
          now,
          timeZone: (await this.settings.get()).timezone,
        });
        if (notice) await this.notifications.create({ title: notice.title, message: notice.message, type: notice.type, link: conversationLink(q.conversationId) });
      } catch (error) {
        this.logger.warn(`parked question notice failed: ${String(error)}`);
      }
    }
  }

  /** The blacklist mark of the step's customer. Never fails the notice: without the mark it still goes out. */
  private async markOf(step: EngineStep, conversationId: string | null): Promise<BlacklistMark | null> {
    try {
      const id = conversationId ?? (await this.conversationOf(step));
      const c = id ? await this.prisma.conversation.findUnique({ where: { id }, select: { customerId: true } }) : null;
      return c ? ((await this.blacklist.marksOf([c.customerId])).get(c.customerId) ?? null) : null;
    } catch {
      return null;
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
      case 'parked_questions':
        return (await this.prisma.parkedQuestion.findUnique({ where: { id: step.id }, select: { conversationId: true } }))?.conversationId ?? null;
    }
  }
}
