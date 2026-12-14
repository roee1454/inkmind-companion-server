import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import type { AppEvents } from '../../../platform/events/event-bus.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { CustomerTeller } from '../reply/teller.service.js';

/**
 * A filed health declaration moves the engine's health form (docs/bot-spec/03, H4-H6): found by the token of
 * its link, so a mother booking for her daughter gets the daughter's form (H5). A submission without a token
 * (a form that cannot carry it) is taken only when the customer has exactly one form waiting.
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
  ) {}

  onModuleInit(): void {
    this.bus.on('health-form.filed', (filed) => this.onFiled(filed));
  }

  async onFiled(filed: AppEvents['health-form.filed']): Promise<void> {
    if ((await this.settings.get()).botEngine !== 'machines') return;
    const form = filed.token ? await this.prisma.healthForm.findUnique({ where: { token: filed.token } }) : await this.onlyWaiting(filed.customerId);
    if (!form) {
      this.logger.warn(`health declaration of customer ${filed.customerId} matches no waiting form`);
      return;
    }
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
    return waiting.length === 1 ? waiting[0]! : null;
  }
}
