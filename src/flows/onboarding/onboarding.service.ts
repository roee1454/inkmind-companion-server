import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { StaffService } from '../../domain/staff/staff.service.js';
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

  private mutate(
    change: (checklist: Checklist) => Checklist,
  ): Promise<Checklist> {
    return this.settings.changeSetupChecklist((stored) =>
      change(parseChecklist(stored)),
    );
  }
}
