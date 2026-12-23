import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import type { AppEvents } from '../../../platform/events/event-bus.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';

/**
 * A filed health declaration moves the engine's health form (docs/bot-spec/03, H4-H6): found by the token of
 * its link, so a mother booking for her daughter gets the daughter's form (H5). A submission without a token
 * (the studio's Google Form cannot hide one) is taken only when the customer has exactly one form waiting;
 * when it could be one of several, or a companion's from their own phone, staff are told instead (BC-064).
 */
@Injectable()
export class HealthFormListener implements OnModuleInit {
  private readonly logger = new Logger(HealthFormListener.name);

  constructor(
    private readonly bus: EventBus,
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly engine: BookingEngineService,
    private readonly teller: CustomerTeller,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.bus.on('health-form.filed', (filed) => this.onFiled(filed));
  }

  async onFiled(filed: AppEvents['health-form.filed']): Promise<void> {
    const form = filed.token ? await this.prisma.healthForm.findUnique({ where: { token: filed.token } }) : await this.onlyWaiting(filed.customerId);
    if (!form) return;
    const { steps } = await this.engine.run((tx, steps) =>
      this.engine.healthForm(tx, steps, form.id, 'submitted', { flagged: filed.flagged }, 'system', {
        answers: filed.answers as object,
        flagged: filed.flagged,
        signedAt: filed.signedAt,
      }),
    );
    if (steps.length) await this.teller.tell(steps, 'timer', form.customerId);
  }

  private async onlyWaiting(customerId: string) {
    const waiting = await this.prisma.healthForm.findMany({ where: { customerId, state: 'sent' }, take: 2 });
    if (waiting.length === 1) return waiting[0]!;
    // None waiting is a declaration with no booking behind it (filled at the studio, or after the hold ended),
    // unless a companion's form waits: it may be theirs, filled from their own phone.
    const companion = waiting.length === 0 && (await this.prisma.healthForm.count({ where: { state: 'sent', appointment: { participant: { not: null } } } })) > 0;
    if (waiting.length > 1 || companion) await this.tellStaff(customerId, waiting.length > 1);
    return null;
  }

  private async tellStaff(customerId: string, several: boolean): Promise<void> {
    const customer = await this.prisma.customer.findUniqueOrThrow({ where: { id: customerId }, select: { name: true, phone: true, conversation: { select: { id: true } } } });
    const who = `${customer.name} (${customer.phone})`;
    this.logger.warn(`health declaration of customer ${customerId} matches no single waiting form`);
    await this.notifications.create({
      title: 'הצהרת בריאות לא שויכה לתור',
      message: several
        ? `התקבלה הצהרת בריאות מ${who}. כמה תורים מחכים להצהרה, ולא ברור לאיזה מהם היא שייכת.`
        : `התקבלה הצהרת בריאות מ${who} בלי תור שמחכה לה. ייתכן שהיא של מלווה שהוזמן יחד עם לקוח אחר.`,
      type: 'warning',
      ...(customer.conversation ? { link: conversationLink(customer.conversation.id) } : {}),
      about: { customerId },
    });
  }
}
