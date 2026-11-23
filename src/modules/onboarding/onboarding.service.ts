import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StaffService } from '../staff/staff.service.js';
import type { ChecklistDto, OnboardingGapDto } from './onboarding.dto.js';
import {
  dismissCard,
  dismissItem,
  findOnboardingGaps,
  parseChecklist,
  type Checklist,
  type ChecklistItemId,
} from './onboarding.rules.js';

/** The first-run wizard for the signed-in owner, and the dashboard's non-blocking setup checklist. */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly staff: StaffService,
  ) {}

  async gaps(user: AuthUser): Promise<OnboardingGapDto[]> {
    const [settings, member] = await Promise.all([
      this.settings.get(),
      this.staff.get(user.id),
    ]);
    return findOnboardingGaps({
      studioName: settings.studioName,
      phone: member.phone,
      portfolioUrl: member.portfolioUrl,
      workWindowCount: member.workHours.length,
    });
  }

  async complete(user: AuthUser): Promise<void> {
    const [gap] = await this.gaps(user);
    if (gap)
      throw domainError(
        409,
        'onboarding_incomplete',
        `לא ניתן לסיים עדיין: ${gap.message}`,
      );
    await this.settings.update({ onboardingCompleted: true });
  }

  async checklist(): Promise<ChecklistDto> {
    return parseChecklist((await this.settings.get()).setupChecklist);
  }

  dismissItem(id: ChecklistItemId): Promise<ChecklistDto> {
    return this.mutate((checklist) => dismissItem(checklist, id));
  }

  dismissCard(): Promise<ChecklistDto> {
    return this.mutate(dismissCard);
  }

  /** Read-modify-write under a row lock, so two simultaneous dismissals both survive. */
  private async mutate(
    change: (checklist: Checklist) => Checklist,
  ): Promise<Checklist> {
    await this.settings.get();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "settings" WHERE singleton = true FOR UPDATE`;
      const row = await tx.settings.findUniqueOrThrow({
        where: { singleton: true },
        select: { setupChecklist: true },
      });
      const next = change(parseChecklist(row.setupChecklist));
      await tx.settings.update({
        where: { singleton: true },
        data: { setupChecklist: next as unknown as Prisma.InputJsonValue },
      });
      return next;
    });
  }
}
